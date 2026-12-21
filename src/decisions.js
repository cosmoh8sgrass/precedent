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

async function publish(decision) {
  // Graph ingestion is best effort: the decision is already saved and a later sync repairs gaps.
  try {
    await pushDecisions([decision]);
  } catch (error) {
    console.warn('Graph push failed for', decision.key, error?.message || error);
  }
  return decision;
}

// `publishNow: false` is for callers that record several decisions and send them to the graph in
// one request afterwards.
export async function createDecision(raw, actor, { publishNow = true } = {}) {
  const input = normalizeDecision(raw);
  const decision = await repo.insertDecision({
    status: 'accepted',
    ...input,
    anchors: input.anchors?.length ? input.anchors : [{ kind: 'global', ref: '*', label: 'Everyone' }],
    deciders: input.deciders?.length ? input.deciders : actor ? [actor] : [],
    createdBy: actor,
  });
  await repo.logEvent(decision.id, 'created', actor, { source: decision.sourceType });
  return publishNow ? publish(decision) : decision;
}

export async function editDecision(id, raw, actor) {
  const existing = await repo.getDecision(id);
  if (!existing) throw new InputError(`Decision ${repo.decisionKey(id)} does not exist.`);
  const patch = normalizeDecision(raw, { partial: true });
  // The form sends every field on every save; only real changes are stored and logged.
  const before = { ...existing, anchors: existing.anchors.map(({ kind, ref, label }) => ({ kind, ref, label })) };
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const changed = Object.keys(patch).filter((field) => !same(patch[field], before[field]));
  if (!changed.length) return existing;
  const decision = await repo.updateDecision(id, Object.fromEntries(changed.map((field) => [field, patch[field]])));
  if (changed.includes('status')) {
    await repo.logEvent(id, 'status_changed', actor, { from: existing.status, to: patch.status });
    await publishStatus(await repo.checkedIssueIds([id]));
  }
  const others = changed.filter((field) => field !== 'status');
  if (others.length) await repo.logEvent(id, 'updated', actor, { fields: others });
  return publish(decision);
}

/**
 * Replaces a decision with a new one and keeps the old one as history. The successor inherits
 * scope and watch terms unless told otherwise, so guardrails do not silently disappear.
 */
export async function supersedeDecision(id, raw, actor, { publishNow = true } = {}) {
  const previous = await repo.getDecision(id);
  if (!previous) throw new InputError(`Decision ${repo.decisionKey(id)} does not exist.`);
  if (previous.status === 'superseded') throw new InputError(`${previous.key} is already superseded.`);
  const input = normalizeDecision(raw);
  const successor = await repo.insertDecision({
    status: 'accepted',
    tags: previous.tags,
    ...input,
    watchTerms: input.watchTerms?.length ? input.watchTerms : previous.watchTerms,
    anchors: input.anchors?.length ? input.anchors : previous.anchors.map(({ kind, ref, label }) => ({ kind, ref, label })),
    deciders: input.deciders?.length ? input.deciders : actor ? [actor] : previous.deciders,
    createdBy: actor,
    isSample: previous.isSample,
  });
  const retired = await repo.updateDecision(id, { status: 'superseded', supersededBy: successor.id });
  await repo.logEvent(id, 'superseded', actor, { by: successor.key });
  await repo.logEvent(successor.id, 'created', actor, { supersedes: previous.key });
  await publishStatus(await repo.checkedIssueIds([id]));
  if (!publishNow) return successor;
  await publish(retired);
  return publish(successor);
}

export async function removeDecision(id) {
  const existing = await repo.getDecision(id);
  if (!existing) return false;
  const issueIds = await repo.checkedIssueIds([id]);
  await repo.deleteDecision(id);
  await publishStatus(issueIds);
  await removeDecisions([id]);
  return true;
}

export async function recordCheck({ decisionId, issue, verdict, source, explanation, actor }) {
  if (!VERDICTS.includes(verdict)) throw new InputError(`Verdict must be one of: ${VERDICTS.join(', ')}.`);
  const decision = await repo.getDecision(decisionId);
  if (!decision) throw new InputError(`Decision ${repo.decisionKey(decisionId)} does not exist.`);
  await repo.insertCheck({
    decisionId,
    issueId: issue.id,
    issueKey: issue.key,
    issueSummary: issue.summary,
    verdict,
    source,
    explanation: truncate(explanation || '', 2000),
    actor,
  });
  await repo.logEvent(decisionId, 'checked', actor, { issueKey: issue.key, verdict, source });
  await publishStatus([issue.id]);
  return decision;
}

async function lineageOf(decision) {
  // Walk back through what this decision replaced, then forward to what replaced it.
  const earlier = [];
  let frontier = [decision.id];
  const seen = new Set(frontier);
  while (frontier.length && earlier.length < 10) {
    const next = [];
    for (const id of frontier) {
      for (const previous of await repo.predecessorsOf(id)) {
        if (seen.has(previous.id)) continue;
        seen.add(previous.id);
        earlier.unshift(previous);
        next.push(previous.id);
      }
    }
    frontier = next;
  }
  const later = [];
  let cursor = decision;
  while (cursor.supersededBy && !seen.has(cursor.supersededBy) && later.length < 10) {
    seen.add(cursor.supersededBy);
    cursor = await repo.getDecision(cursor.supersededBy);
    if (!cursor) break;
    later.push(cursor);
  }
  const brief = (d) => ({ id: d.id, key: d.key, title: d.title, status: d.status, decidedAt: d.decidedAt });
  return { earlier: earlier.map(brief), later: later.map(brief) };
}

/** Work the decision reaches through the graph, grouped by the anchor that carries it there. */
async function reachOf(decision, cloudId) {
  const groups = [];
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
  for (const anchor of decision.anchors.slice(0, 6)) {
    if (anchor.kind === 'issue') {
      const graph = cloudId ? await governedWork(cloudId, anchor.ref) : null;
      let items = graph
        ? [...graph.children.map((i) => ({ ...i, relation: 'child' })), ...graph.blocked.map((i) => ({ ...i, relation: 'blocked by it' }))]
        : [];
      // The graph indexes new work a few minutes late; an empty answer is checked against Jira.
      if (items.length) used.add('teamwork-graph');
      else items = await fromJira(`parent = ${anchor.ref} ORDER BY updated DESC`, 'child');
      groups.push({ anchor, items });
    } else if (anchor.kind === 'project') {
      let items = ((cloudId && (await spaceWork(cloudId, anchor.ref))) || []).map((i) => ({ ...i, relation: 'in this space' }));
      if (items.length) used.add('teamwork-graph');
      else items = await fromJira(`project = ${anchor.ref} ORDER BY updated DESC`, 'in this space');
      groups.push({ anchor, items });
    } else if (anchor.kind === 'label' || anchor.kind === 'component') {
      const jql = `${anchor.kind === 'label' ? 'labels' : 'component'} = "${anchor.ref.replace(/"/g, '')}" ORDER BY updated DESC`;
      groups.push({ anchor, items: await fromJira(jql, `has this ${anchor.kind}`) });
    } else {
      groups.push({ anchor, items: [] });
    }
  }
  const source = used.size > 1 ? 'mixed' : used.has('teamwork-graph') ? 'teamwork-graph' : used.has('jira') ? 'jira' : null;
  return { source, groups };
}

export async function decisionDetail(id, { cloudId, withReach = true } = {}) {
  const decision = await repo.getDecision(id);
  if (!decision) return null;
  const [lineage, checks, events, reach] = await Promise.all([
    lineageOf(decision),
    repo.checksForDecision(id),
    repo.eventsForDecision(id),
    withReach
      ? reachOf(decision, cloudId).catch((error) => {
          if (needsConsent(error)) throw error;
          console.warn('Could not compute reach', error?.message || error);
          return { source: null, groups: [] };
        })
      : null,
  ]);
  return { decision, lineage, checks, events, reach };
}
