import { rankDecisions } from './search.js';
import { readText, signalOf } from './watch.js';

// Two decisions are about the same subject when they share several words that few others use.
const OVERLAP_MIN_SCORE = 6;
const OVERLAP_MIN_TERMS = 3;
const SHOWN = 3;

/**
 * Current decisions that a new one may contradict or repeat: [{ decision, kind, terms }].
 *
 * It contradicts one when it says to do what the other rules out, whichever of the two came first.
 * It overlaps with one when both are about the same subject, which usually means the older one
 * should be replaced and not joined by a second.
 */
export function relatedDecisions(draft, decisions) {
  const others = decisions.filter((d) => d.id !== draft.id);
  const reading = readText(draft.title, draft.statement);
  const contradicted = [];
  for (const decision of others) {
    const terms = signalOf(decision, reading).terms;
    const reverse = terms.length ? [] : signalOf(draft, readText(decision.title, decision.statement)).terms;
    if (terms.length || reverse.length) contradicted.push({ decision, kind: 'contradicts', terms: terms.length ? terms : reverse });
  }
  const overlapping = rankDecisions(others, `${draft.title} ${draft.statement}`, SHOWN)
    .filter((match) => match.score >= OVERLAP_MIN_SCORE && match.terms.length >= OVERLAP_MIN_TERMS && !contradicted.some((c) => c.decision === match.decision))
    .map(({ decision, terms }) => ({ decision, kind: 'overlaps', terms }));
  return [...contradicted, ...overlapping].slice(0, SHOWN);
}
