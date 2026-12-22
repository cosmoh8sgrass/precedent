import Resolver from '@forge/resolver';
import { afterSave, findPastDecisions, flagOpenWork, openWorkMentioning } from './backlog.js';
import * as repo from './db/repo.js';
import { ensureSchema } from './db/schema.js';
import { evaluateIssue } from './engine/applicability.js';
import { againstDecisionsInForce, isOpen, pressureByDecision, standingChecks } from './engine/pressure.js';
import { getIssue, getUsers, needsConsent, visibleIssueIds, whoAmI } from './jira.js';
import { ping } from './graph/twg.js';
import { connectionStatus, syncAll } from './graph/connector.js';
import {
  InputError,
  createDecision,
  decisionDetail,
  decisionReach,
  editDecision,
  recordCheck,
  removeDecision,
  normalizeDecision,
  resolveScope,
  supersedeDecision,
} from './decisions.js';
import { loadSampleData, clearSampleData, listWritableProjects, sampleScenario } from './seed.js';
import { AGENT_KEY, AGENT_NAME, appIds, getSettings, rememberSite, saveSettings } from './site.js';

const resolver = new Resolver();

// The most work items Jira reports on in one request.
const VISIBILITY_LOOKUP_MAX = 100;

/**
 * Wraps a handler so the UI always receives { ok, data } or { ok: false, error }.
 * Expected problems (bad input) keep their message; anything else is logged and summarised.
 */
function define(name, handler) {
  resolver.define(name, async (request) => {
    try {
      const { context } = request;
      // Housekeeping runs beside the request instead of ahead of it. Only the first request after
      // an install finds something to do, and a query that ran too early is asked again.
      const [data] = await Promise.all([handler(request.payload || {}, context), ensureSchema(), rememberSite({ siteUrl: context.siteUrl, cloudId: context.cloudId })]);
      return { ok: true, data };
    } catch (error) {
      if (needsConsent(error)) throw error;
      if (error instanceof InputError) return { ok: false, error: error.message };
      console.error(`Resolver ${name} failed`, error?.stack || error);
      return { ok: false, error: 'Something went wrong on our side. Please try again.' };
    }
  });
}

const requireId = (value) => {
  const id = repo.parseDecisionId(value);
  if (!id) throw new InputError('Missing decision id.');
  return id;
};

const issueIdsOf = (rows) => [...new Set(rows.map((row) => row.issueId).filter(Boolean).map(String))];

/**
 * Returns a test for "may the current person see the work item this row came from".
 * Checks and inbox entries carry text copied from work items, and the hub is open to everyone on
 * the site, so that text is only shown to people who could have read it in Jira.
 */
async function viewerCanSee(issueIds) {
  if (!issueIds.length) return () => true;
  try {
    const visible = await visibleIssueIds(issueIds);
    return (row) => !row.issueId || visible.has(String(row.issueId));
  } catch (error) {
    if (needsConsent(error)) throw error;
    // A hub that goes blank whenever this lookup fails would be worse than the gap it closes.
    console.warn('Could not check which work items the viewer can see; showing all', error?.message || error);
    return () => true;
  }
}

/** What every page needs to know before it can draw anything, and nothing that takes a query. */
function session(context, { settings, connector = null }) {
  const { appId, environmentId } = appIds();
  return {
    siteUrl: context.siteUrl,
    appId,
    environmentId,
    agent: { key: AGENT_KEY, name: AGENT_NAME },
    mcpUrl: `https://mcp.atlassian.com/forge/${appId}`,
    settings,
    connector,
  };
}

/** The decision list with how much work runs into each one, so the list shows where the pressure is. */
async function decisionList() {
  const [decisions, checks] = await Promise.all([repo.listDecisions(), repo.recentChecks(400)]);
  return { decisions, pressure: pressureByDecision(againstDecisionsInForce(standingChecks(checks), decisions)) };
}

/** Everything the hub draws on its first screen, in one round trip. */
define('hub.load', async (_payload, context) => {
  const [list, inbox, settings, connector] = await Promise.all([
    decisionList(),
    repo.inboxCount(),
    getSettings(),
    connectionStatus(),
    // Not used, but it has to happen here: a person who has not granted access yet gets Forge's
    // consent prompt once, on opening, instead of a failure halfway through their first action.
    whoAmI(),
  ]);
  return { session: session(context, { settings, connector }), list, inbox };
});

define('decisions.get', async ({ id }) => {
  const detail = await decisionDetail(requireId(id));
  if (!detail) throw new InputError('That decision no longer exists.');
  const canSee = await viewerCanSee(issueIdsOf(detail.checks));
  const checks = detail.checks.filter(canSee);
  // The history names work items too, so it only names those the checks above may show.
  const shown = new Set(checks.map((check) => check.issueKey));
  const named = (event) => (event.type === 'taught' ? event.detail?.from : event.detail?.issueKey);
  return { ...detail, checks, events: detail.events.filter((event) => !named(event) || shown.has(named(event))) };
});

define('decisions.reach', async ({ id }, context) => (await decisionReach(requireId(id), { cloudId: context.cloudId })) || { source: null, groups: [] });

/** Answers a save with the decision and how much work already in the backlog it runs into. */
async function saved(saving, actor, also = []) {
  const [decision, { autoFlag }] = await Promise.all([saving, getSettings()]);
  const { flagged } = await afterSave(decision, actor, { sweep: autoFlag, also });
  return { decision, flagged };
}

define('decisions.save', async ({ id, decision }, context) => {
  if (!decision) throw new InputError('Nothing to save.');
  if (!id) return saved(createDecision({ ...decision, sourceType: decision.sourceType || 'manual' }, context.accountId), context.accountId);
  const edited = await editDecision(requireId(id), decision, context.accountId);
  return edited.changed ? saved(edited.decision, context.accountId) : { decision: edited.decision, flagged: 0 };
});

define('decisions.supersede', async ({ id, decision }, context) => {
  if (!decision) throw new InputError('Describe the decision that replaces this one.');
  const { successor, replaced } = await supersedeDecision(requireId(id), { ...decision, sourceType: 'manual' }, context.accountId);
  return saved(successor, context.accountId, [replaced]);
});

// What a decision would run into, asked while it is still being written.
define('openWork.preview', async ({ decision }) => {
  const draft = normalizeDecision(decision || {}, { partial: true });
  return { issues: await openWorkMentioning({ title: '', statement: '', alternatives: [], watchTerms: [], ...draft }) };
});

define('openWork.check', async ({ id }, context) => {
  const decision = await repo.getDecision(requireId(id));
  if (!decision) throw new InputError('That decision no longer exists.');
  const { found, flagged } = await flagOpenWork(decision, context.accountId);
  return { found: found.length, flagged };
});

define('decisions.delete', async ({ id }) => ({ deleted: await removeDecision(requireId(id)) }));

/** Everything the work item panel draws, in one round trip. */
define('panel.load', async (_payload, context) => {
  const issue = context.extension?.issue;
  if (!issue?.key) throw new InputError('No work item in context.');
  const [evaluation, candidates, settings] = await Promise.all([
    evaluateIssue({ issueIdOrKey: issue.key, issueId: issue.id, cloudId: context.cloudId, asUser: true }),
    issue.id ? repo.candidatesForIssue(issue.id) : [],
    getSettings(),
  ]);
  return { session: session(context, { settings }), ...evaluation, candidates };
});

define('issue.check', async ({ issueKey, decisionId, verdict, explanation }, context) => {
  const target = issueKey || context.extension?.issue?.key;
  if (!target) throw new InputError('No work item in context.');
  await recordCheck({ decisionId: requireId(decisionId), reading: getIssue(target, { asUser: true }), verdict, source: 'user', explanation, actor: context.accountId });
  return { recorded: true };
});

define('inbox.list', async () => {
  const candidates = await repo.listCandidates('new');
  const canSee = await viewerCanSee(issueIdsOf(candidates));
  return { candidates: candidates.filter(canSee) };
});

define('inbox.resolve', async ({ id, action, decision }, context) => {
  const candidate = await repo.getCandidate(Number(id));
  // Someone who cannot open the work item is told the same as if the suggestion were gone.
  if (!candidate || !(await viewerCanSee(issueIdsOf([candidate])))(candidate)) throw new InputError('That suggestion is no longer in the inbox.');
  if (action === 'dismiss') {
    await repo.resolveCandidate(candidate.id, 'dismissed');
    return { dismissed: true };
  }
  if (!decision) throw new InputError('Fill in the decision before recording it.');
  const anchors = decision.anchors?.length
    ? decision.anchors
    : candidate.issueId
      ? [{ kind: 'issue', ref: candidate.issueId, label: candidate.issueKey }]
      : [];
  const created = await createDecision(
    { ...decision, anchors, sourceType: candidate.sourceType, sourceRef: candidate.sourceRef, sourceUrl: candidate.sourceUrl },
    context.accountId
  );
  const [result] = await Promise.all([saved(created, context.accountId), repo.resolveCandidate(candidate.id, 'recorded', created.id)]);
  return result;
});

define('inbox.lookBack', async ({ projectId }) => findPastDecisions(projectId));

define('insights', async () => {
  const [decisions, checks, plans] = await Promise.all([repo.listDecisions(), repo.recentChecks(500), repo.planCheckTotals()]);
  const byId = new Map(decisions.map((d) => [d.id, d]));

  const standing = standingChecks(checks);
  // Only decisions still in force can be under pressure; a flag on a replaced one is history.
  const open = againstDecisionsInForce(standing, decisions).filter(isOpen);
  const known = checks.filter((c) => byId.has(c.decisionId));

  const contested = new Map();
  for (const check of open) contested.set(check.decisionId, (contested.get(check.decisionId) || 0) + 1);

  // One lookup covers both lists below: the newest checks first, then as many open ones as fit.
  // A row that did not fit is left out rather than shown unchecked.
  const canSee = await viewerCanSee(issueIdsOf([...known.slice(0, 30), ...open]).slice(0, VISIBILITY_LOOKUP_MAX));

  return {
    inForce: decisions.filter((d) => d.status === 'accepted').length,
    plans,
    reviewDue: decisions.filter((d) => d.reviewDue).map((d) => ({ id: d.id, key: d.key, title: d.title, reviewBy: d.reviewBy })),
    // A decision that keeps colliding with new work is either unknown or wrong; both need attention.
    contested: [...contested.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id, hits]) => ({ id, key: byId.get(id).key, title: byId.get(id).title, hits })),
    openFlags: open
      .filter(canSee)
      .slice(0, 25)
      .map((c) => ({ ...c, decisionKey: byId.get(c.decisionId).key, decisionTitle: byId.get(c.decisionId).title })),
    recent: known
      .filter(canSee)
      .slice(0, 12)
      .map((c) => ({ ...c, decisionKey: byId.get(c.decisionId).key, decisionTitle: byId.get(c.decisionId).title })),
    bySource: decisions.reduce((acc, d) => ({ ...acc, [d.sourceType]: (acc[d.sourceType] || 0) + 1 }), {}),
    totals: {
      decisions: decisions.length,
      caught: open.length,
      resolved: standing.filter((c) => ['complies', 'acknowledged'].includes(c.verdict)).length,
    },
  };
});

define('settings.save', async ({ settings }) => saveSettings(settings));

define('graph.status', async () => {
  const [connector, apiReachable] = await Promise.all([connectionStatus(), ping()]);
  return { connector, apiReachable };
});

define('graph.sync', async () => ({ result: await syncAll(), connector: await connectionStatus() }));

define('scope.resolve', async ({ text }) => resolveScope(text, { asUser: true }));

define('people.lookup', async ({ ids }) => ({ people: await getUsers(Array.isArray(ids) ? ids.map(String) : []) }));

/** Spaces to choose from, with the one to offer first: where the sample scenario lives, or where the person worked last. */
define('projects.list', async () => {
  const [projects, scenario] = await Promise.all([listWritableProjects(), sampleScenario()]);
  const suggested = projects.find((p) => p.key === scenario?.project?.key) || projects.find((p) => p.type === 'software') || projects[0];
  return { projects, suggested: suggested?.id || null, scenario };
});

define('sample.load', async ({ projectKey }, context) => loadSampleData({ projectKey, actor: context.accountId, cloudId: context.cloudId }));

define('sample.clear', async () => clearSampleData());

export const handler = resolver.getDefinitions();
