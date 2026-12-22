import * as repo from './db/repo.js';
import { canBrowse, getIssue, getProject, needsConsent, searchIssues } from './jira.js';
import { governedWork, spaceWork } from './graph/twg.js';
import { pushDecisions, removeDecisions } from './graph/connector.js';
import { parseScopeToken } from './engine/scope.js';
import { publishStatus } from './status.js';
import { parseList, truncate } from './util/text.js';

const STATUSES = ['proposed', 'accepted', 'superseded', 'retired'];
const ANCHOR_KINDS = ['global', 'project', 'issue', 'label', 'component', 'goal'];
const VERDICTS = ['conflicts', 'complies', 'acknowledged', 'dismissed', 'flagged'];

export class InputError extends Error {}

function cleanAlternatives(value) {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === 'string' ? { option: item.trim(), reason: '' } : { option: String(item.option || '').trim(), reason: String(item.reason || '').trim() }))
      .filter((item) => item.option);
  }
  // Agents pass one string: "Document store - no transactions; Key-value store - vendor lock-in".
  return String(value)
    .split(/;|\n/)
    .map((part) => {
      const [option, ...reason] = part.split(/\s[-–—:]\s/);
      return { option: (option || '').trim(), reason: reason.join(' - ').trim() };
    })
    .filter((item) => item.option);
}

function cleanDate(value) {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

/** Validates and normalises decision fields from any entry point (UI, agent, MCP, sample data). */
export function normalizeDecision(raw, { partial = false } = {}) {
  const out = {};
  const has = (field) => raw[field] !== undefined && raw[field] !== null;

  if (has('title') || !partial) {
    out.title = truncate(String(raw.title || '').trim(), 255);
    if (!out.title) throw new InputError('A decision needs a title.');
  }
  if (has('statement') || !partial) {
    out.statement = String(raw.statement || '').trim();
    if (!out.statement) throw new InputError('A decision needs a statement of what was decided.');
  }
  if (has('rationale')) out.rationale = String(raw.rationale).trim();
  if (has('consequences')) out.consequences = String(raw.consequences).trim();
  if (has('alternatives')) out.alternatives = cleanAlternatives(raw.alternatives);
  if (has('watchTerms')) out.watchTerms = [...new Set(parseList(raw.watchTerms).map((t) => t.toLowerCase()))].slice(0, 40);
  if (has('tags')) out.tags = [...new Set(parseList(raw.tags).map((t) => t.toLowerCase()))].slice(0, 12);
  if (has('deciders')) out.deciders = [...new Set(parseList(raw.deciders))].slice(0, 20);
  if (has('status')) {
    if (!STATUSES.includes(raw.status)) throw new InputError(`Status must be one of: ${STATUSES.join(', ')}.`);
    out.status = raw.status;
  }
  if (has('decidedAt')) out.decidedAt = cleanDate(raw.decidedAt);
  if (raw.reviewBy !== undefined) out.reviewBy = cleanDate(raw.reviewBy);
  if (has('reviewInDays') && Number(raw.reviewInDays) > 0) {
    out.reviewBy = new Date(Date.now() + Number(raw.reviewInDays) * 86400000).toISOString();
  }
  if (has('anchors')) {
    out.anchors = (raw.anchors || [])
      .filter((a) => a && ANCHOR_KINDS.includes(a.kind))
      .map((a) => ({ kind: a.kind, ref: a.kind === 'global' ? '*' : String(a.ref ?? '').trim(), label: a.label || (a.kind === 'global' ? 'Everyone' : String(a.ref)) }))
      .filter((a) => a.ref);
  }
  for (const field of ['sourceType', 'sourceRef', 'sourceUrl', 'isSample']) if (has(field)) out[field] = raw[field];
  return out;
}

/**
 * Turns the loose scope text an agent or a person types ("PAY-12, project PAY, label:payments,
 * everyone") into anchors with stable ids, so a moved or renamed issue stays attached.
 */
export async function resolveScope(scopeText, { asUser = true, viewer = null, fallbackIssue = null } = {}) {
  const anchors = [];
  const unresolved = [];
  // Reading as the app sees everything, so the person asking is checked against Jira separately.
  const visible = async (target) => asUser || !viewer || canBrowse(viewer, target);
  for (const token of parseList(scopeText)) {
    const value = token.trim();
    const { kind: kindHint, body } = parseScopeToken(value);
    if (kindHint === 'global') {
      anchors.push({ kind: 'global', ref: '*', label: 'Everyone' });
      continue;
    }

    if (kindHint === 'label' || kindHint === 'component') {
      anchors.push({ kind: kindHint, ref: body.toLowerCase(), label: body });
      continue;
    }
    if (/^[A-Z][A-Z0-9_]*-\d+$/i.test(body)) {
      try {
        const issue = await getIssue(body.toUpperCase(), { asUser });
        if (await visible({ issueKey: issue.key })) anchors.push({ kind: 'issue', ref: issue.id, label: issue.key });
        else unresolved.push(value);
      } catch (error) {
        if (needsConsent(error)) throw error;
        unresolved.push(value);
      }
      continue;
    }
    if (/^[A-Z][A-Z0-9_]{1,9}$/i.test(body)) {
      try {
        const project = await getProject(body.toUpperCase(), { asUser });
        if (await visible({ projectKey: project.key })) anchors.push({ kind: 'project', ref: String(project.id), label: `${project.name} (${project.key})` });
        else unresolved.push(value);
      } catch (error) {
        if (needsConsent(error)) throw error;
        unresolved.push(value);
      }
      continue;
    }
    unresolved.push(value);
  }
  if (!anchors.length && fallbackIssue) anchors.push({ kind: 'issue', ref: fallbackIssue.id, label: fallbackIssue.key });
  return { anchors, unresolved };
}

/** Copies decisions to the Teamwork Graph. Best effort: they are already saved, and a later sync repairs gaps. */
export async function publish(decisions) {
  try {
    await pushDecisions(decisions);
  } catch (error) {
    console.warn('Graph push failed for', decisions.map((d) => d.key).join(', '), error?.message || error);
  }
}

const ready = (raw, actor) => {
  const input = normalizeDecision(raw);
  return {
    status: 'accepted',
    ...input,
    anchors: input.anchors?.length ? input.anchors : [{ kind: 'global', ref: '*', label: 'Everyone' }],
    deciders: input.deciders?.length ? input.deciders : actor ? [actor] : [],
    createdBy: actor,
  };
};

/**
 * Records decisions, in the order given. Like every function here that changes one, it leaves
 * telling the graph and checking open work to the caller, which can do both at once (see
 * afterSave in backlog.js).
 */
export const createDecisions = async (raws, actor) => repo.insertDecisions(raws.map((raw) => ready(raw, actor)));

export const createDecision = async (raw, actor) => (await createDecisions([raw], actor))[0];

/** Resolves to { decision, changed }: saving a form nobody touched changes nothing and is not logged. */
export async function editDecision(id, raw, actor) {
  const existing = await repo.getDecision(id);
  if (!existing) throw new InputError(`Decision ${repo.decisionKey(id)} does not exist.`);
  const patch = normalizeDecision(raw, { partial: true });
  // The form sends every field on every save; only real changes are stored and logged.
  const before = { ...existing, anchors: existing.anchors.map(({ kind, ref, label }) => ({ kind, ref, label })) };
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const changed = Object.keys(patch).filter((field) => !same(patch[field], before[field]));
  if (!changed.length) return { decision: existing, changed: false };
  const decision = await repo.updateDecision(id, Object.fromEntries(changed.map((field) => [field, patch[field]])));
  const others = changed.filter((field) => field !== 'status');
  await Promise.all([
    repo.logEvents([
      ...(changed.includes('status') ? [{ decisionId: id, type: 'status_changed', actor, detail: { from: existing.status, to: patch.status } }] : []),
      ...(others.length ? [{ decisionId: id, type: 'updated', actor, detail: { fields: others } }] : []),
    ]),
    changed.includes('status') ? repo.checkedIssueIds([id]).then(publishStatus) : null,
  ]);
  return { decision, changed: true };
}

/**
 * Replaces a decision with a new one and keeps the old one as history. The successor inherits
 * scope and watch terms unless told otherwise, so guardrails do not silently disappear.
 */
export async function supersedeDecision(id, raw, actor) {
  const previous = await repo.getDecision(id);
  if (!previous) throw new InputError(`Decision ${repo.decisionKey(id)} does not exist.`);
  if (previous.status === 'superseded') throw new InputError(`${previous.key} is already superseded.`);
  const input = normalizeDecision(raw);
  const [successor] = await repo.insertDecisions(
    [
      {
        status: 'accepted',
        tags: previous.tags,
        ...input,
        watchTerms: input.watchTerms?.length ? input.watchTerms : previous.watchTerms,
        anchors: input.anchors?.length ? input.anchors : previous.anchors.map(({ kind, ref, label }) => ({ kind, ref, label })),
        deciders: input.deciders?.length ? input.deciders : actor ? [actor] : previous.deciders,
        createdBy: actor,
        isSample: previous.isSample,
      },
    ],
    () => ({ supersedes: previous.key })
  );
  const [replaced] = await Promise.all([
    repo.updateDecision(id, { status: 'superseded', supersededBy: successor.id }),
    repo.logEvent(id, 'superseded', actor, { by: successor.key }),
  ]);
  await repo.checkedIssueIds([id]).then(publishStatus);
  return { replaced, successor };
}

export async function removeDecision(id) {
  const [existing, issueIds] = await Promise.all([repo.getDecision(id), repo.checkedIssueIds([id])]);
  if (!existing) return false;
  await repo.deleteDecision(id);
  await Promise.all([publishStatus(issueIds), removeDecisions([id])]);
  return true;
}

/** Logs a verdict. `reading` may still be on its way: the decision is looked up in the meantime. */
export async function recordCheck({ decisionId, reading, verdict, source, explanation, actor }) {
  if (!VERDICTS.includes(verdict)) throw new InputError(`Verdict must be one of: ${VERDICTS.join(', ')}.`);
  const [issue, decision] = await Promise.all([reading, repo.getDecision(decisionId)]);
  if (!decision) throw new InputError(`Decision ${repo.decisionKey(decisionId)} does not exist.`);
  await Promise.all([
    repo.insertCheck({
      decisionId,
      issueId: issue.id,
      issueKey: issue.key,
      issueSummary: issue.summary,
      verdict,
      source,
      explanation: truncate(explanation || '', 2000),
      actor,
    }),
    repo.logEvent(decisionId, 'checked', actor, { issueKey: issue.key, verdict, source }),
  ]);
  await publishStatus([issue.id]);
  return { decision, issue };
}

/** What a decision replaced, oldest first, and what replaced it since. */
function lineageOf(decision, replacements) {
  const byId = new Map(replacements.map((d) => [d.id, d]));
  const seen = new Set([decision.id]);
  const earlier = [];
  let frontier = [decision.id];
  while (frontier.length) {
    const before = replacements.filter((d) => frontier.includes(d.supersededBy) && !seen.has(d.id));
    for (const d of before) seen.add(d.id);
    earlier.unshift(...before);
    frontier = before.map((d) => d.id);
  }
  const later = [];
  let next = byId.get(decision.supersededBy);
  while (next && !seen.has(next.id)) {
    seen.add(next.id);
    later.push(next);
    next = byId.get(next.supersededBy);
  }
  const brief = ({ supersededBy, ...rest }) => rest;
  return { earlier: earlier.map(brief), later: later.map(brief) };
}

/** Work the decision reaches through the graph, grouped by the anchor that carries it there. */
async function reachOf(decision, cloudId) {
  // Records where the listed work was actually read from, so the page never credits the graph
  // for something Jira search answered (or for a decision that needed no lookup at all).
  const used = new Set();
  const fromJira = async (jql, relation) => {
    try {
      const items = (await searchIssues(jql, { max: 25 })).map((i) => ({ ...i, relation }));
      if (items.length) used.add('jira');
      return items;
    } catch (error) {
      if (needsConsent(error)) throw error;
      return [];
    }
  };
  const under = async (anchor) => {
    if (anchor.kind === 'issue') {
      const graph = cloudId ? await governedWork(cloudId, anchor.ref) : null;
      const items = graph
        ? [...graph.children.map((i) => ({ ...i, relation: 'child' })), ...graph.blocked.map((i) => ({ ...i, relation: 'blocked by it' }))]
        : [];
      // The graph indexes new work a few minutes late; an empty answer is checked against Jira.
      if (!items.length) return fromJira(`parent = ${anchor.ref} ORDER BY updated DESC`, 'child');
      used.add('teamwork-graph');
      return items;
    }
    if (anchor.kind === 'project') {
      const items = ((cloudId && (await spaceWork(cloudId, anchor.ref))) || []).map((i) => ({ ...i, relation: 'in this space' }));
      if (!items.length) return fromJira(`project = ${anchor.ref} ORDER BY updated DESC`, 'in this space');
      used.add('teamwork-graph');
      return items;
    }
    if (anchor.kind === 'label' || anchor.kind === 'component') {
      return fromJira(`${anchor.kind === 'label' ? 'labels' : 'component'} = "${anchor.ref.replace(/"/g, '')}" ORDER BY updated DESC`, `has this ${anchor.kind}`);
    }
    return [];
  };
  const groups = await Promise.all(decision.anchors.slice(0, 6).map(async (anchor) => ({ anchor, items: await under(anchor) })));
  const source = used.size > 1 ? 'mixed' : used.has('teamwork-graph') ? 'teamwork-graph' : used.has('jira') ? 'jira' : null;
  return { source, groups };
}

export async function decisionReach(id, { cloudId }) {
  const decision = await repo.getDecision(id);
  return decision ? reachOf(decision, cloudId) : null;
}

/** A decision with everything recorded about it. The work it reaches is asked for separately: that takes Jira and the graph. */
export async function decisionDetail(id) {
  const [decision, replacements, checks, events] = await Promise.all([repo.getDecision(id), repo.replacements(), repo.checksForDecision(id), repo.eventsForDecision(id)]);
  return decision ? { decision, lineage: lineageOf(decision, replacements), checks, events } : null;
}
