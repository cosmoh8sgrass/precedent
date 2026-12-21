import { rank } from '../util/text.js';

/** Decisions ranked against a text: [{ decision, score, terms }], best first. */
export function rankDecisions(decisions, text, limit) {
  const ranked = rank(
    text,
    decisions.map((d) => ({
      id: d.id,
      text: `${d.key} ${d.title} ${d.title} ${d.statement} ${d.rationale} ${d.tags.join(' ')} ${d.watchTerms.join(' ')} ${d.anchors.map((a) => a.label).join(' ')}`,
    }))
  );
  const byId = new Map(decisions.map((d) => [d.id, d]));
  return ranked.slice(0, limit).map((r) => ({ decision: byId.get(r.id), score: r.score, terms: r.terms }));
}

/**
 * Decisions matching what someone searched for.
 *
 * Ranking compares whole words. Text written without spaces between words, or a query that is
 * only part of a word, shares none, so when ranking finds nothing the query is looked for as it
 * was typed.
 */
export function findDecisions(decisions, text, limit) {
  const ranked = rankDecisions(decisions, text, limit).map((match) => match.decision);
  if (ranked.length) return ranked;
  const needle = text.toLowerCase();
  return decisions.filter((d) => `${d.title}\n${d.statement}\n${d.rationale}`.toLowerCase().includes(needle)).slice(0, limit);
}
