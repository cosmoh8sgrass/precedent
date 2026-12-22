import { standingChecks } from './pressure.js';
import { asksFor, readText, signalOf, stillWatches } from './watch.js';

// Three false alarms and nothing else is a pattern, not bad luck.
const NOISY_AFTER = 3;
// Words that this much open work uses say nothing about any one work item.
const TOO_COMMON = 10;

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

/**
 * Tries new watch terms on real work before a decision takes them on, so that learning from one
 * missed conflict does not buy a stream of false alarms: [{ term, refused }], where refused says
 * why not, or is null.
 *
 * missed: the work item the words should have given away. cleared: work already judged to follow
 * the decision. open: work still to be done. Each is { key, summary, description }.
 */
export function tryTerms(decision, terms, { missed = null, cleared = [], open = [] }) {
  const read = (issue) => ({ key: issue.key, reading: readText(issue.summary, issue.description) });
  // Work that is flagged today says nothing about a new word.
  const quiet = (issues) => issues.map(read).filter(({ reading }) => !signalOf(decision, reading).terms.length);
  const [learnedFrom, clearedQuiet, openQuiet] = [missed && read(missed), quiet(cleared), quiet(open)];

  return terms.map((term) => {
    const taught = { ...decision, watchTerms: [...decision.watchTerms, term] };
    const flags = ({ reading }) => signalOf(taught, reading).terms.length > 0;
    const reason = () => {
      if (stillWatches(decision, term)) return 'already watched for';
      if (asksFor(decision, term)) return 'this is what the decision asks for';
      if (learnedFrom && !flags(learnedFrom)) return `${learnedFrom.key} does not say it in these words`;
      const alarm = clearedQuiet.find(flags);
      if (alarm) return `${alarm.key} says it too, and follows the decision`;
      const common = openQuiet.filter(flags).length;
      return common > TOO_COMMON ? `too common: ${common} open work items say it` : null;
    };
    return { term, refused: reason() };
  });
}
