import { detectDecision, suggestTitle } from './detect.js';
import { readText, searchTerms, signalOf } from './watch.js';

// Words people use around a decision. Deliberately wider than what detectDecision accepts: Jira
// only narrows down which work items to read, and the sentence itself is judged afterwards.
const DECISION_TALK = [
  'decision',
  'we decided',
  'we have decided',
  'team decided',
  'we agreed',
  'we concluded',
  'signed off on',
  'settled on',
  'ruled out',
  'going with',
  'go with',
  'going ahead with',
  'standardising on',
  'standardizing on',
  'sticking with',
  'committing to',
  'from now on',
  'going forward',
  'effective immediately',
  'resolution',
  'ADR',
];

/** A JQL text search for these exact words, in this order. Quotes and backslashes would end it early. */
const phrase = (value) => `"\\"${String(value).replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim()}\\""`;

const searchable = (terms) => terms.map((t) => String(t || '').trim()).filter((t) => /[\p{L}\p{N}]/u.test(t));

// Jira answers a search with this many alternatives without trouble. The terms someone chose come first.
const SEARCHED_MAX = 40;

/** Open work whose own text may run into a decision, or null when there is nothing to search for. */
export function openWorkJql(decision) {
  const wanted = searchable(searchTerms(decision, SEARCHED_MAX));
  if (!wanted.length) return null;
  const clauses = wanted.flatMap((term) => [`summary ~ ${phrase(term)}`, `description ~ ${phrase(term)}`]);
  return `statusCategory != Done AND (${clauses.join(' OR ')}) ORDER BY updated DESC`;
}

/** Work in one space where someone may have written a decision down, in the text or in a comment. */
export function decisionTalkJql(projectId) {
  return `project = ${Number(projectId)} AND (${DECISION_TALK.map((words) => `text ~ ${phrase(words)}`).join(' OR ')}) ORDER BY updated DESC`;
}

/**
 * Of the work a search returned, what a decision really runs into. Jira's search is looser than the
 * check that runs on new work (it matches word stems), so the same check decides here. The work item
 * a decision was recorded on is left out: that is where it was made.
 */
export function openWorkHits(issues, decision) {
  const madeOn = new Set((decision.anchors || []).filter((a) => a.kind === 'issue').map((a) => String(a.ref)));
  return issues
    .filter((issue) => !madeOn.has(String(issue.id)) && issue.key !== decision.sourceRef)
    .map((issue) => ({ ...issue, terms: signalOf(decision, readText(issue.summary, issue.description)).terms }))
    .filter((issue) => issue.terms.length);
}

/** The decisions written down on one work item, as inbox entries dated when they were written. */
export function pastDecisions(issue) {
  const entry = (text, rest) => {
    const found = detectDecision(text);
    if (!found) return null;
    return { issueId: issue.id, issueKey: issue.key, issueSummary: issue.summary, excerpt: found.excerpt, suggestedTitle: suggestTitle(found.excerpt), ...rest };
  };
  return [
    entry(issue.description, { sourceType: 'jira_issue', sourceRef: `issue:${issue.id}`, author: issue.reporter, createdAt: issue.created }),
    ...issue.comments
      // Precedent's own notes, and other apps', talk about decisions without making any. A comment
      // kept to one role stays there: the inbox is open to everyone who can see the work item.
      .filter((comment) => !comment.byApp && !comment.restricted && !/^Precedent:/i.test(comment.text))
      .map((comment) => entry(comment.text, { sourceType: 'jira_comment', sourceRef: `comment:${comment.id}`, author: comment.author, createdAt: comment.created })),
  ].filter(Boolean);
}
