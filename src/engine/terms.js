import { standingChecks } from './pressure.js';

// Three false alarms and nothing else is a pattern, not bad luck.
const NOISY_AFTER = 3;

/**
 * How the words a decision watches for have done so far, from its checks, newest first:
 * noisy: words that were flagged several times and never turned out to matter.
 * missed: work that went against the decision without any watched word giving it away.
 */
export function watchRecord(checks) {
  const flaggedFor = new Map();
  for (const check of checks) {
    if (check.verdict === 'flagged') flaggedFor.set(String(check.issueId), new Set([...(flaggedFor.get(String(check.issueId)) || []), ...check.matchedTerms]));
  }
  const record = new Map();
  const missed = [];
  for (const { issueId, issueKey, verdict } of standingChecks(checks)) {
    const terms = flaggedFor.get(String(issueId));
    if (verdict === 'conflicts' && !terms) missed.push(issueKey);
    for (const term of terms || []) {
      const entry = record.get(term) || { term, cleared: 0, conflicts: 0 };
      if (verdict === 'conflicts') entry.conflicts += 1;
      else if (verdict !== 'flagged') entry.cleared += 1;
      record.set(term, entry);
    }
  }
  return { noisy: [...record.values()].filter((r) => r.cleared >= NOISY_AFTER && !r.conflicts), missed };
}
