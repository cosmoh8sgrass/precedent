import { getIssue, needsConsent } from '../jira.js';
import { workContext } from '../graph/twg.js';
import { ACTIVE_STATUSES, deleteFlag, findAnchors, insertFlagOnce, latestChecksForIssue, listDecisions, logEvent } from '../db/repo.js';
import { assess } from './assess.js';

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

/**
 * Works out which decisions bear on a work item and why.
 *
 * A decision applies when it is anchored to the work item or to something the item descends
 * from in the graph. Decisions that are not anchored still surface when the item mentions one
 * of their watch terms, or reads like them (BM25), because the dangerous conflicts are the
 * ones nobody thought to link. A decision someone has given a verdict on stays as well.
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

  return { issue, context, ...assess({ issue, active, viaByDecision, checks }) };
}

export const mentions = (terms) => `Mentions ${terms.map((t) => `"${t}"`).join(', ')}, which this decision watches for.`;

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
      explanation: mentions(item.signal),
      matchedTerms: item.signal,
      actor,
    });
    if (!inserted) continue;
    await logEvent(item.decision.id, 'flagged', actor, { issueKey: evaluation.issue.key, terms: item.signal });
    fresh.push(item);
  }
  return fresh;
}

/**
 * Removes the automatic flags that the latest edit made untrue, so that fixing a work item
 * clears it everywhere. Verdicts given by a person or an agent are left alone. The flag can be
 * raised again if the watch term comes back.
 */
export async function clearStaleFlags(evaluation) {
  for (const decisionId of evaluation.staleFlags) await deleteFlag(decisionId, evaluation.issue.id);
  return evaluation.staleFlags;
}
