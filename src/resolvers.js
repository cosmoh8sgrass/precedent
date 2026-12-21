import Resolver from '@forge/resolver';
import * as repo from './db/repo.js';
import { ensureSchema } from './db/schema.js';
import { evaluateIssue } from './engine/applicability.js';
import { getIssue, getUsers, needsConsent, whoAmI } from './jira.js';
import { ping } from './graph/twg.js';
import { connectionStatus, syncAll } from './graph/connector.js';
import {
  InputError,
  createDecision,
  decisionDetail,
  editDecision,
  recordCheck,
  removeDecision,
  resolveScope,
  supersedeDecision,
} from './decisions.js';
import { loadSampleData, clearSampleData, listWritableProjects, sampleScenario } from './seed.js';
import { AGENT_KEY, AGENT_NAME, appIds, getSettings, rememberSite, saveSettings } from './site.js';

const resolver = new Resolver();

/**
 * Wraps a handler so the UI always receives { ok, data } or { ok: false, error }.
 * Expected problems (bad input) keep their message; anything else is logged and summarised.
 */
function define(name, handler) {
  resolver.define(name, async (request) => {
    try {
      const { context } = request;
      await ensureSchema();
      await rememberSite({ siteUrl: context.siteUrl, cloudId: context.cloudId });
      return { ok: true, data: await handler(request.payload || {}, context) };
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

define('bootstrap', async (_payload, context) => {
  // Asked first and on its own: a person who has not granted access yet gets Forge's consent
  // prompt once, here, instead of a failure halfway through their first action.
  const person = await whoAmI();
  const [counts, settings, connector] = await Promise.all([repo.counts(), getSettings(), connectionStatus()]);
  const { appId, environmentId } = appIds();
  return {
    me: context.accountId,
    myName: person?.name || '',
    cloudId: context.cloudId,
    siteUrl: context.siteUrl,
    appId,
    environmentId,
    environmentType: context.environmentType,
    moduleType: context.extension?.type || null,
    issue: context.extension?.issue || null,
    project: context.extension?.project || null,
    agent: { key: AGENT_KEY, name: AGENT_NAME },
    mcpUrl: `https://mcp.atlassian.com/forge/${appId}`,
    counts,
    settings,
    connector,
  };
});

define('decisions.list', async () => {
  const [decisions, counts, checks] = await Promise.all([repo.listDecisions(), repo.counts(), repo.recentChecks(400)]);
  // Per-decision activity, so the log can show where each decision is under pressure.
  const pressure = {};
  const latest = new Map();
  for (const check of [...checks].reverse()) latest.set(`${check.decisionId}:${check.issueId}`, check);
  for (const check of latest.values()) {
    const entry = (pressure[check.decisionId] ||= { open: 0, conflicts: 0, cleared: 0 });
    if (check.verdict === 'flagged') entry.open += 1;
    else if (check.verdict === 'conflicts') entry.conflicts += 1;
    else if (check.verdict === 'complies' || check.verdict === 'acknowledged') entry.cleared += 1;
  }
  return { decisions, counts, pressure };
});

define('decisions.get', async ({ id }, context) => {
  const detail = await decisionDetail(requireId(id), { cloudId: context.cloudId });
  if (!detail) throw new InputError('That decision no longer exists.');
  return detail;
});

define('decisions.save', async ({ id, decision }, context) => {
  if (!decision) throw new InputError('Nothing to save.');
  return id ? editDecision(requireId(id), decision, context.accountId) : createDecision({ ...decision, sourceType: decision.sourceType || 'manual' }, context.accountId);
});

define('decisions.supersede', async ({ id, decision }, context) => {
  if (!decision) throw new InputError('Describe the decision that replaces this one.');
  return supersedeDecision(requireId(id), { ...decision, sourceType: 'manual' }, context.accountId);
});

define('decisions.delete', async ({ id }) => ({ deleted: await removeDecision(requireId(id)) }));

define('issue.evaluate', async ({ issueKey }, context) => {
  const target = issueKey || context.extension?.issue?.key;
  if (!target) throw new InputError('No work item in context.');
  const [evaluation, candidates] = await Promise.all([
    evaluateIssue({ issueIdOrKey: target, cloudId: context.cloudId, asUser: true }),
    context.extension?.issue?.id ? repo.candidatesForIssue(context.extension.issue.id) : Promise.resolve([]),
  ]);
  return { ...evaluation, candidates };
});

define('issue.check', async ({ issueKey, decisionId, verdict, explanation }, context) => {
  const target = issueKey || context.extension?.issue?.key;
  if (!target) throw new InputError('No work item in context.');
  const issue = await getIssue(target, { asUser: true });
  await recordCheck({ decisionId: requireId(decisionId), issue, verdict, source: 'user', explanation, actor: context.accountId });
  return { recorded: true };
});

define('inbox.list', async () => ({ candidates: await repo.listCandidates('new') }));

define('inbox.resolve', async ({ id, action, decision }, context) => {
  const candidate = await repo.getCandidate(Number(id));
  if (!candidate) throw new InputError('That suggestion is no longer in the inbox.');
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
  await repo.resolveCandidate(candidate.id, 'recorded', created.id);
  return { decision: created };
});

define('insights', async () => {
  const [decisions, checks, counts] = await Promise.all([repo.listDecisions(), repo.recentChecks(500), repo.counts()]);
  const byId = new Map(decisions.map((d) => [d.id, d]));

  const latest = new Map();
  for (const check of [...checks].reverse()) latest.set(`${check.decisionId}:${check.issueId}`, check);
  const current = [...latest.values()];

  const contested = new Map();
  for (const check of current) {
    if (!['flagged', 'conflicts'].includes(check.verdict)) continue;
    contested.set(check.decisionId, (contested.get(check.decisionId) || 0) + 1);
  }

  return {
    counts,
    reviewDue: decisions.filter((d) => d.reviewDue).map((d) => ({ id: d.id, key: d.key, title: d.title, reviewBy: d.reviewBy })),
    // A decision that keeps colliding with new work is either unknown or wrong; both need attention.
    contested: [...contested.entries()]
      .filter(([id]) => byId.has(id))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id, hits]) => ({ id, key: byId.get(id).key, title: byId.get(id).title, hits })),
    openFlags: current
      .filter((c) => ['flagged', 'conflicts'].includes(c.verdict) && byId.has(c.decisionId))
      .slice(0, 25)
      .map((c) => ({ ...c, decisionKey: byId.get(c.decisionId).key, decisionTitle: byId.get(c.decisionId).title })),
    recent: checks
      .filter((c) => byId.has(c.decisionId))
      .slice(0, 12)
      .map((c) => ({ ...c, decisionKey: byId.get(c.decisionId).key, decisionTitle: byId.get(c.decisionId).title })),
    bySource: decisions.reduce((acc, d) => ({ ...acc, [d.sourceType]: (acc[d.sourceType] || 0) + 1 }), {}),
    totals: {
      decisions: decisions.length,
      caught: current.filter((c) => ['flagged', 'conflicts'].includes(c.verdict)).length,
      resolved: current.filter((c) => ['complies', 'acknowledged'].includes(c.verdict)).length,
    },
  };
});

define('settings.save', async ({ settings }) => saveSettings(settings));

define('graph.status', async () => ({ connector: await connectionStatus(), apiReachable: await ping() }));

define('graph.sync', async () => ({ result: await syncAll(), connector: await connectionStatus() }));

define('scope.resolve', async ({ text }) => resolveScope(text, { asUser: true }));

define('people.lookup', async ({ ids }) => ({ people: await getUsers(Array.isArray(ids) ? ids.map(String) : []) }));

define('projects.list', async () => ({ projects: await listWritableProjects() }));

define('sample.load', async ({ projectKey }, context) => loadSampleData({ projectKey, actor: context.accountId, cloudId: context.cloudId }));

define('sample.status', async () => ({ scenario: await sampleScenario() }));

define('sample.clear', async () => clearSampleData());

export const handler = resolver.getDefinitions();
