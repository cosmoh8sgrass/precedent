/** What a decision replaced, oldest first, and what replaced it since. */
export function lineageOf(decision, decisions) {
  const byId = new Map(decisions.map((d) => [d.id, d]));
  const seen = new Set([decision.id]);
  const earlier = [];
  let frontier = [decision.id];
  while (frontier.length) {
    const before = decisions.filter((d) => frontier.includes(d.supersededBy) && !seen.has(d.id));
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
  const brief = ({ id, key, title, status, decidedAt }) => ({ id, key, title, status, decidedAt });
  return { earlier: earlier.map(brief), later: later.map(brief) };
}
