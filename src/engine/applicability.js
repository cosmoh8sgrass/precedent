import { getIssue, needsConsent } from '../jira.js';
import { ancestorsAbove, workContext } from '../graph/twg.js';
import { deleteFlags, insertFlags, latestChecksForIssue, listDecisions, logEvents } from '../db/repo.js';
import { assess } from './assess.js';
import { ACTIVE_STATUSES } from './pressure.js';
import { describeTerms } from './watch.js';

const asRelative = ({ id, key, summary }) => ({ id: String(id), key, summary });

/** The parent of a work item's parent, from Jira, so an epic-level decision reaches subtasks even without the graph. */
async function grandparentOf(issue, asUser) {
  try {
    const { parent } = await getIssue(issue.parent.id, { asUser, fields: 'parent' });
    return parent ? [asRelative(parent)] : [];
  } catch (error) {
    if (needsConsent(error)) throw error;
    console.warn('Could not read parent of', issue.parent.key, error.message);
    return [];
  }
}

/**
 * The relationships through which a work item can inherit a decision.
 *
 * Teamwork Graph relationships and the ones on the work item's own Jira fields are combined.
 * The graph reaches further (goals, more levels of hierarchy) but indexes a new work item a few
 * minutes after it is created, and a relationship it has not caught up on must not hide an
 * inherited decision. Event triggers have no user to query the graph as, so they use Jira alone.
 *
 * reading and knowingId are promises: the graph is asked as soon as the id is known, without
 * waiting for Jira to return the work item.
 */
async function relationshipsOf(reading, knowingId, cloudId, asUser) {
  const useGraph = Boolean(asUser && cloudId);
  const around = useGraph ? knowingId.then((id) => workContext(cloudId, id)) : null;
  const above = reading.then((issue) =>
    issue.parent ? Promise.all([useGraph ? ancestorsAbove(cloudId, issue.parent.id) : [], grandparentOf(issue, asUser)]) : [[], []]
  );
  const [issue, graph, [graphAbove, jiraAbove]] = await Promise.all([reading, around, above]);

  let added = 0;
  const combine = (fromGraph, fromJira) => {
    const out = [...fromGraph];
    for (const item of fromJira) {
      if (out.some((known) => String(known.id) === String(item.id))) continue;
      out.push(item);
      added += 1;
    }
    return out;
  };
  const context = {
    ancestors: combine([...(graph?.parents || []), ...graphAbove], [...(issue.parent ? [asRelative(issue.parent)] : []), ...jiraAbove]),
    blockers: combine(graph?.blockers || [], issue.links.filter((l) => l.relation === 'blocker')),
    linked: combine(graph?.linked || [], issue.links.filter((l) => l.relation === 'linked')),
    goals: graph?.goals || [],
  };
  // Says where the relationships shown to the person were read from, so the label stays true.
  context.source = !graph ? 'jira' : added ? 'mixed' : 'teamwork-graph';
  return context;
}

/** Every place a decision can be recorded and reach this work item from: { kind, ref, via }. */
function sourcesOf(issue, context) {
  const related = (kind) => (item) => ({ kind: 'issue', ref: item.id, via: { kind, label: item.key, detail: item.summary } });
  return [
    { kind: 'issue', ref: issue.id, via: { kind: 'direct', label: issue.key } },
    ...context.ancestors.map(related('parent')),
    ...context.blockers.map(related('blocker')),
    ...context.linked.map(related('linked')),
    ...context.goals.map((goal) => ({ kind: 'goal', ref: goal.ari, via: { kind: 'goal', label: goal.name, url: goal.url } })),
    ...issue.components.map((component) => ({ kind: 'component', ref: component.toLowerCase(), via: { kind: 'component', label: component } })),
    ...issue.labels.map((label) => ({ kind: 'label', ref: label.toLowerCase(), via: { kind: 'label', label } })),
    ...(issue.project ? [{ kind: 'project', ref: issue.project.id, via: { kind: 'project', label: issue.project.name || issue.project.key } }] : []),
    { kind: 'global', ref: '*', via: { kind: 'global', label: 'Everyone' } },
  ];
}

/**
 * Works out which decisions bear on a work item and why.
 *
 * A decision applies when it is anchored to the work item or to something the item descends
 * from in the graph. Decisions that are not anchored still surface when the item mentions one
 * of their watch terms, or reads like them (BM25), because the dangerous conflicts are the
 * ones nobody thought to link. A decision someone has given a verdict on stays as well.
 *
 * Pass issueId when it is known: then nothing below waits for Jira to return the work item.
 */
export async function evaluateIssue({ issueIdOrKey, issueId = null, cloudId, asUser = false, issue: known = null }) {
  const reading = known ? Promise.resolve(known) : getIssue(issueIdOrKey, { asUser });
  const id = known?.id || issueId || (/^\d+$/.test(String(issueIdOrKey)) ? issueIdOrKey : null);
  const knowingId = id ? Promise.resolve(String(id)) : reading.then((issue) => issue.id);

  const [issue, context, active, checks] = await Promise.all([
    reading,
    relationshipsOf(reading, knowingId, cloudId, asUser),
    listDecisions({ statuses: ACTIVE_STATUSES }),
    knowingId.then(latestChecksForIssue),
  ]);

  const waysIn = new Map();
  for (const { kind, ref, via } of sourcesOf(issue, context)) {
    const place = `${kind}:${ref}`;
    waysIn.set(place, [...(waysIn.get(place) || []), via]);
  }
  const viaByDecision = new Map();
  for (const decision of active) {
    const via = [];
    for (const anchor of decision.anchors) {
      for (const way of waysIn.get(`${anchor.kind}:${anchor.ref}`) || []) {
        if (!via.some((v) => v.kind === way.kind && v.label === way.label)) via.push(way);
      }
    }
    if (via.length) viaByDecision.set(decision.id, via);
  }

  return { issue, context, ...assess({ issue, active, viaByDecision, checks }) };
}

export const mentions = (decision, terms) => `Mentions ${describeTerms(decision, terms).join(', ')}, which this decision watches for.`;

/**
 * Records a "flagged" check for every watch-term hit that has not been looked at yet.
 * Returns the newly flagged items so the caller can notify people once, not on every edit.
 */
export async function persistFlags(evaluation, actor = null) {
  const { issue } = evaluation;
  const unseen = evaluation.items.filter((item) => item.state === 'flagged' && !item.check);
  // One statement per flag, because each one has to say for itself whether this run raised it.
  const raised = await Promise.all(
    unseen.map((item) =>
      insertFlags([
        { decisionId: item.decision.id, issueId: issue.id, issueKey: issue.key, issueSummary: issue.summary, explanation: mentions(item.decision, item.signal), matchedTerms: item.signal, actor },
      ])
    )
  );
  const fresh = unseen.filter((_, index) => raised[index] === 1);
  await logEvents(fresh.map((item) => ({ decisionId: item.decision.id, type: 'flagged', actor, detail: { issueKey: issue.key, terms: item.signal } })));
  return fresh;
}

/**
 * Removes the automatic flags that the latest edit made untrue, so that fixing a work item
 * clears it everywhere. Verdicts given by a person or an agent are left alone. The flag can be
 * raised again if the watch term comes back.
 */
export async function clearStaleFlags(evaluation) {
  await deleteFlags(evaluation.staleFlags.map((decisionId) => ({ decisionId, issueId: evaluation.issue.id })));
  return evaluation.staleFlags;
}
