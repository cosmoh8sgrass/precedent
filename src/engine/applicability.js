import { getIssue, needsConsent } from '../jira.js';
import { workContext } from '../graph/twg.js';
import { ACTIVE_STATUSES, findAnchors, insertFlagOnce, latestChecksForIssue, listDecisions, logEvent } from '../db/repo.js';
import { findWatchTerms, rank } from '../util/text.js';

// Lower number = stronger claim on the work item. Used to order "why this applies" paths.
const VIA_ORDER = { direct: 0, parent: 1, blocker: 2, goal: 3, linked: 4, component: 5, label: 6, project: 7, global: 8, watch: 9, similar: 10 };

const SUGGESTION_MIN_SCORE = 2.2;
const SUGGESTION_MIN_TERMS = 2;
const MAX_SUGGESTIONS = 3;

/**
 * Collects every graph node that can hand a decision down to this work item.
 *
 * Teamwork Graph relationships and the ones on the work item's own Jira fields are combined.
 * The graph reaches further (goals, more levels of hierarchy) but indexes a new work item a few
 * minutes after it is created, and a relationship it has not caught up on must not hide an
 * inherited decision. Event triggers have no user to query the graph as, so they use Jira alone.
 */
async function collectSources(issue, cloudId, asUser) {
  const sources = [{ kind: 'issue', ref: issue.id, via: { kind: 'direct', label: issue.key } }];
  const graph = asUser && cloudId ? await workContext(cloudId, issue.id) : null;

  const fromJira = { ancestors: [], blockers: issue.links.filter((l) => l.relation === 'blocker'), linked: issue.links.filter((l) => l.relation === 'linked') };
  if (issue.parent) {
    fromJira.ancestors.push({ id: issue.parent.id, key: issue.parent.key, summary: issue.parent.summary });
    // One extra hop so an epic-level decision reaches subtasks even without the graph.
    if (!graph?.ancestors.length) {
      try {
        const parent = await getIssue(issue.parent.id, { asUser });
        if (parent.parent) fromJira.ancestors.push({ id: parent.parent.id, key: parent.parent.key, summary: parent.parent.summary });
      } catch (error) {
        if (needsConsent(error)) throw error;
        console.warn('Could not read parent of', issue.parent.key, error.message);
      }
    }
  }

  let added = 0;
  const combine = (fromGraph, extra) => {
    const out = [...fromGraph];
    for (const item of extra) {
      if (out.some((known) => String(known.id) === String(item.id))) continue;
      out.push(item);
      added += 1;
    }
    return out;
  };

  const context = {
    ancestors: combine(graph?.ancestors || [], fromJira.ancestors),
    blockers: combine(graph?.blockers || [], fromJira.blockers),
    linked: combine(graph?.linked || [], fromJira.linked),
    goals: graph?.goals || [],
  };
  // Says where the relationships shown to the person were read from, so the label stays true.
  context.source = !graph ? 'jira' : added ? 'mixed' : 'teamwork-graph';

  for (const item of context.ancestors) {
    sources.push({ kind: 'issue', ref: item.id, via: { kind: 'parent', label: item.key, detail: item.summary } });
  }
  for (const item of context.blockers) {
    sources.push({ kind: 'issue', ref: item.id, via: { kind: 'blocker', label: item.key, detail: item.summary } });
  }
  for (const item of context.linked) {
    sources.push({ kind: 'issue', ref: item.id, via: { kind: 'linked', label: item.key, detail: item.summary } });
  }
  for (const goal of context.goals) {
    sources.push({ kind: 'goal', ref: goal.ari, via: { kind: 'goal', label: goal.name, url: goal.url } });
  }
  for (const component of issue.components) {
    sources.push({ kind: 'component', ref: component.toLowerCase(), via: { kind: 'component', label: component } });
  }
  for (const label of issue.labels) {
    sources.push({ kind: 'label', ref: label.toLowerCase(), via: { kind: 'label', label } });
  }
  if (issue.project) {
    sources.push({ kind: 'project', ref: issue.project.id, via: { kind: 'project', label: issue.project.name || issue.project.key } });
  }
  sources.push({ kind: 'global', ref: '*', via: { kind: 'global', label: 'Everyone' } });

  return { sources, context };
}

function stateFor(check, signal, anchored) {
  if (check?.verdict === 'conflicts') return 'conflict';
  if (check?.verdict === 'complies') return 'clear';
  if (check?.verdict === 'acknowledged') return 'acknowledged';
  if (check?.verdict === 'dismissed') return anchored ? 'applies' : 'hidden';
  if (signal.length) return 'flagged';
  return anchored ? 'applies' : 'suggested';
}

const STATE_ORDER = { conflict: 0, flagged: 1, applies: 2, acknowledged: 3, clear: 4, suggested: 5 };

/**
 * Works out which decisions bear on a work item and why.
 *
 * A decision applies when it is anchored to the work item or to something the item descends
 * from in the graph. Decisions that are not anchored still surface when the item mentions one
 * of their watch terms, or reads like them (BM25), because the dangerous conflicts are the
 * ones nobody thought to link.
 */
export async function evaluateIssue({ issueIdOrKey, cloudId, asUser = false, issue: known = null }) {
  const issue = known || (await getIssue(issueIdOrKey, { asUser }));
  const { sources, context } = await collectSources(issue, cloudId, asUser);

  const [anchors, active, checks] = await Promise.all([
    findAnchors(sources.map(({ kind, ref }) => ({ kind, ref }))),
    listDecisions({ statuses: ACTIVE_STATUSES }),
    latestChecksForIssue(issue.id),
  ]);

  const viaByDecision = new Map();
  for (const anchor of anchors) {
    const matching = sources.filter((s) => s.kind === anchor.kind && String(s.ref) === String(anchor.ref));
    const list = viaByDecision.get(anchor.decisionId) || [];
    for (const source of matching) {
      if (!list.some((v) => v.kind === source.via.kind && v.label === source.via.label)) list.push(source.via);
    }
    viaByDecision.set(anchor.decisionId, list);
  }

  const issueText = `${issue.summary}\n${issue.description}`;
  const unanchored = active.filter((d) => !viaByDecision.has(d.id));
  const similarity = new Map(
    rank(
      `${issue.summary} ${issue.summary} ${issue.description}`,
      unanchored.map((d) => ({ id: d.id, text: `${d.title} ${d.title} ${d.statement} ${d.tags.join(' ')} ${d.watchTerms.join(' ')}` }))
    ).map((r) => [r.id, r])
  );

  const items = [];
  let suggestions = 0;
  for (const decision of active) {
    const signal = findWatchTerms(issueText, decision.watchTerms);
    const via = [...(viaByDecision.get(decision.id) || [])];
    const anchored = via.length > 0;

    if (!anchored) {
      const similar = similarity.get(decision.id);
      if (signal.length) {
        via.push({ kind: 'watch', label: signal.join(', ') });
      } else if (similar && similar.score >= SUGGESTION_MIN_SCORE && similar.terms.length >= SUGGESTION_MIN_TERMS && suggestions < MAX_SUGGESTIONS) {
        via.push({ kind: 'similar', label: similar.terms.slice(0, 4).join(', '), score: Number(similar.score.toFixed(2)) });
        suggestions += 1;
      } else {
        continue;
      }
    }

    via.sort((a, b) => VIA_ORDER[a.kind] - VIA_ORDER[b.kind]);
    const check = checks[decision.id] || null;
    const state = stateFor(check, signal, anchored);
    if (state === 'hidden') continue;
    items.push({ decision, via, signal, check, state, anchored });
  }

  items.sort(
    (a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || VIA_ORDER[a.via[0].kind] - VIA_ORDER[b.via[0].kind] || b.decision.id - a.decision.id
  );

  const tally = { conflict: 0, flagged: 0, applies: 0, acknowledged: 0, clear: 0, suggested: 0 };
  for (const item of items) tally[item.state] += 1;

  return { issue, context, items, tally };
}

/**
 * Records a "flagged" check for every watch-term hit that has not been looked at yet.
 * Returns the newly flagged items so the caller can notify people once, not on every edit.
 */
export async function persistFlags(evaluation, actor = null) {
  const fresh = [];
  for (const item of evaluation.items) {
    if (item.state !== 'flagged' || item.check) continue;
    const inserted = await insertFlagOnce({
      decisionId: item.decision.id,
      issueId: evaluation.issue.id,
      issueKey: evaluation.issue.key,
      issueSummary: evaluation.issue.summary,
      explanation: `Mentions ${item.signal.map((t) => `"${t}"`).join(', ')}, which this decision watches for.`,
      matchedTerms: item.signal,
      actor,
    });
    if (!inserted) continue;
    await logEvent(item.decision.id, 'flagged', actor, { issueKey: evaluation.issue.key, terms: item.signal });
    fresh.push(item);
  }
  return fresh;
}
