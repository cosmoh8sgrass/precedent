import * as repo from './db/repo.js';
import { mentions } from './engine/applicability.js';
import { decisionTalkJql, openWorkHits, openWorkJql, pastDecisions } from './engine/backlog.js';
import { standingChecks } from './engine/pressure.js';
import { getProject, needsConsent, searchDiscussions, searchIssues } from './jira.js';
import { getSite, issueUrl } from './site.js';
import { publishStatus } from './status.js';
import { InputError } from './decisions.js';

/**
 * Everything here looks backwards. The triggers only see work from the day the app was installed
 * and check it against the decisions known at that moment; a team that has been in Jira for years
 * has open work and old discussions the triggers never saw.
 */

const OPEN_WORK_MAX = 50;
const DISCUSSIONS_MAX = 100;
const WRITES_AT_ONCE = 8;

async function inBatches(items, run) {
  for (let start = 0; start < items.length; start += WRITES_AT_ONCE) await Promise.all(items.slice(start, start + WRITES_AT_ONCE).map(run));
}

/** Open work the current person can see that mentions one of a decision's watch terms. */
export async function openWorkMentioning({ watchTerms, anchors }) {
  const jql = openWorkJql(watchTerms);
  if (!jql) return [];
  const issues = await searchIssues(jql, { asUser: true, max: OPEN_WORK_MAX, fields: 'summary,description,status,issuetype,project' });
  return openWorkHits(issues, { watchTerms, anchors }).map(({ description, ...issue }) => issue);
}

/**
 * Checks work that already exists against a decision that was just recorded or changed, so that a
 * new decision reaches the backlog too. Only the flag is recorded: a comment on dozens of old
 * work items at once would be noise. Work someone has already judged keeps its verdict.
 */
export async function flagOpenWork(decision, actor) {
  const standing = standingChecks(await repo.checksForDecision(decision.id, 1000));
  // A flag raised for a word the decision no longer watches for has nothing behind it.
  const outdated = standing.filter((check) => check.verdict === 'flagged' && !check.matchedTerms.some((term) => decision.watchTerms.includes(term)));
  await inBatches(outdated, (check) => repo.deleteFlag(decision.id, check.issueId));
  if (!repo.ACTIVE_STATUSES.includes(decision.status)) {
    await publishStatus(outdated.map((check) => check.issueId));
    return { found: [], flagged: 0 };
  }

  const found = await openWorkMentioning(decision);
  const known = new Set(standing.filter((check) => !outdated.includes(check)).map((check) => String(check.issueId)));
  const fresh = found.filter((issue) => !known.has(issue.id));
  // Lists show the newest check first, so the work people touched last is recorded last.
  await inBatches([...fresh].reverse(), (issue) =>
    repo.insertFlagOnce({
      decisionId: decision.id,
      issueId: issue.id,
      issueKey: issue.key,
      issueSummary: issue.summary,
      explanation: mentions(issue.terms),
      matchedTerms: issue.terms,
      actor: null,
    })
  );
  if (fresh.length) await repo.logEvent(decision.id, 'swept', actor, { flagged: fresh.length });
  await publishStatus([...outdated.map((check) => check.issueId), ...fresh.map((issue) => issue.id)]);
  return { found, flagged: fresh.length };
}

/** For use right after a decision is saved: the decision stands even when this check fails. */
export async function flagOpenWorkAfterSave(decision, actor) {
  try {
    return await flagOpenWork(decision, actor);
  } catch (error) {
    console.warn('Could not check open work against', decision.key, error?.message || error);
    return { found: [], flagged: 0 };
  }
}

/**
 * Reads what was said on a space's existing work and queues the decisions in it for a person to
 * confirm. A sentence that was queued before, whatever became of it, is not queued again.
 */
export async function findPastDecisions(projectId) {
  let project;
  try {
    project = await getProject(String(projectId || ''), { asUser: true });
  } catch (error) {
    if (needsConsent(error)) throw error;
    throw new InputError('Pick a space you can see.');
  }
  const [{ issues, more }, site] = await Promise.all([searchDiscussions(decisionTalkJql(project.id), { max: DISCUSSIONS_MAX }), getSite()]);
  const found = issues.flatMap(pastDecisions);
  let added = 0;
  await inBatches(found, async (candidate) => {
    if (await repo.insertCandidate({ ...candidate, sourceUrl: issueUrl(site, candidate.issueKey) })) added += 1;
  });
  return { project: { key: project.key, name: project.name }, read: issues.length, more, found: found.length, added };
}
