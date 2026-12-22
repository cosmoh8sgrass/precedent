import { rank } from '../util/text.js';
import { readText, signalOf } from './watch.js';

// Lower number = stronger claim on the work item. Used to order "why this applies" paths.
const VIA_ORDER = { direct: 0, parent: 1, blocker: 2, goal: 3, linked: 4, component: 5, label: 6, project: 7, global: 8, watch: 9, similar: 10, checked: 11 };

const SUGGESTION_MIN_SCORE = 2.2;
const SUGGESTION_MIN_TERMS = 2;
const MAX_SUGGESTIONS = 3;

// A verdict someone gave on purpose. It outlives whatever first tied the decision to the item.
const VERDICTS_GIVEN = ['conflicts', 'complies', 'acknowledged'];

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
 * Decides where a work item stands against each decision in force.
 *
 * issue: { summary, description }. viaByDecision: Map of decision id to the relationships that
 * anchor it to the item. checks: latest check per decision id.
 *
 * signal holds the mentions that may go against a decision, leaving the ones that move away from
 * what it rules out and so raise nothing.
 *
 * Finished work raises nothing: asking for a review of it helps nobody. A verdict stays.
 *
 * staleFlags lists the decisions whose automatic flag no longer has anything behind it, because
 * the work item was edited or finished since.
 */
export function assess({ issue, active, viaByDecision, checks }) {
  const reading = readText(issue.summary, issue.description);
  const unanchored = active.filter((d) => !viaByDecision.has(d.id));
  const similarity = new Map(
    rank(
      `${issue.summary} ${issue.summary} ${issue.description}`,
      unanchored.map((d) => ({ id: d.id, text: `${d.title} ${d.title} ${d.statement} ${d.tags.join(' ')} ${d.watchTerms.join(' ')}` }))
    ).map((r) => [r.id, r])
  );

  const finished = issue.statusCategory === 'done';
  const items = [];
  const staleFlags = [];
  let suggestions = 0;
  for (const decision of active) {
    const { terms, leaving } = signalOf(decision, reading);
    const via = [...(viaByDecision.get(decision.id) || [])];
    // The discussion that led to a decision names what it ruled out. That is no conflict.
    const madeHere = decision.sourceRef && (decision.sourceRef === issue.key || via.some((v) => v.kind === 'direct'));
    const signal = finished || madeHere ? [] : terms;
    const anchored = via.length > 0;
    const check = checks[decision.id] || null;

    if (check?.verdict === 'flagged' && check.source === 'rule' && !signal.length) staleFlags.push(decision.id);

    if (!anchored) {
      const similar = similarity.get(decision.id);
      if (signal.length) {
        via.push({ kind: 'watch', label: signal.join(', ') });
      } else if (VERDICTS_GIVEN.includes(check?.verdict)) {
        via.push({ kind: 'checked', label: 'Checked on this work item' });
      } else if (similar && similar.score >= SUGGESTION_MIN_SCORE && similar.terms.length >= SUGGESTION_MIN_TERMS && suggestions < MAX_SUGGESTIONS) {
        via.push({ kind: 'similar', label: similar.terms.slice(0, 4).join(', '), score: Number(similar.score.toFixed(2)) });
        suggestions += 1;
      } else {
        continue;
      }
    }

    via.sort((a, b) => VIA_ORDER[a.kind] - VIA_ORDER[b.kind]);
    const state = stateFor(check, signal, anchored);
    if (state === 'hidden') continue;
    items.push({ decision, via, signal, leaving, check, state, anchored });
  }

  items.sort(
    (a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || VIA_ORDER[a.via[0].kind] - VIA_ORDER[b.via[0].kind] || b.decision.id - a.decision.id
  );

  const tally = { conflict: 0, flagged: 0, applies: 0, acknowledged: 0, clear: 0, suggested: 0 };
  for (const item of items) tally[item.state] += 1;

  return { items, tally, staleFlags };
}
