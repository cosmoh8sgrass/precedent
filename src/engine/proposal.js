import { rankDecisions } from './search.js';
import { readText, signalOf } from './watch.js';

// A decision is offered as related only when the plan shares enough of its wording to be about
// the same thing. One common word (the product area, say) appears in most decisions and proves
// nothing.
const RELATED_MIN_SCORE = 2.2;
const RELATED_MIN_TERMS = 2;
const MAX_RESULTS = 8;

/**
 * Which decisions a described plan runs into: [{ decision, watchTermsFound, score }].
 * Decisions whose watch terms the plan mentions come first; those are the likely conflicts.
 * projectKey narrows the related ones to a space; a watch-term hit is reported wherever it is.
 */
export function assessProposal(proposal, decisions, { projectKey = '' } = {}) {
  const scopeKey = String(projectKey || '').trim().toUpperCase();
  const inScope = (d) =>
    !scopeKey || d.anchors.some((a) => a.kind === 'global' || a.label.toUpperCase().includes(scopeKey) || a.label.toUpperCase().startsWith(`${scopeKey}-`));

  const similar = new Map(rankDecisions(decisions, proposal, decisions.length).map((m) => [m.decision.id, m]));
  const reading = readText('', proposal);
  const results = [];
  for (const decision of decisions) {
    const watchTermsFound = signalOf(decision, reading).terms;
    const match = similar.get(decision.id);
    const related = match && match.score >= RELATED_MIN_SCORE && match.terms.length >= RELATED_MIN_TERMS && inScope(decision);
    if (!watchTermsFound.length && !related) continue;
    results.push({ decision, watchTermsFound, score: match?.score || 0 });
  }
  results.sort((a, b) => Number(b.watchTermsFound.length > 0) - Number(a.watchTermsFound.length > 0) || b.score - a.score);
  return results.slice(0, MAX_RESULTS);
}
