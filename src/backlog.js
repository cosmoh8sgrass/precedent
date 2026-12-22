import * as repo from './db/repo.js';
import { mentions } from './engine/applicability.js';
import { decisionTalkJql, openWorkHits, openWorkJql, pastDecisions } from './engine/backlog.js';
import { ACTIVE_STATUSES, standingChecks } from './engine/pressure.js';
import { stillWatches } from './engine/watch.js';
import { getProject, needsConsent, searchDiscussions, searchIssues } from './jira.js';
import { getSite, issueUrl } from './site.js';
import { publishStatus } from './status.js';
import { InputError, publish } from './decisions.js';
import { HUB_CHANNEL, announce } from './live.js';

/**
 * Everything here looks backwards. The triggers only see work from the day the app was installed
 * and check it against the decisions known at that moment; a team that has been in Jira for years
 * has open work and old discussions the triggers never saw.
 */

const OPEN_WORK_MAX = 50;
const DISCUSSIONS_MAX = 100;
const FOUND_MAX = 200;

/** Open work the current person can see that mentions one of a decision's watch terms. */
export async function openWorkMentioning(decision, { withText = false } = {}) {
  const jql = openWorkJql(decision);
  if (!jql) return [];
  const issues = await searchIssues(jql, { asUser: true, max: OPEN_WORK_MAX, fields: 'summary,description,status,issuetype,project' });
  const hits = openWorkHits(issues, decision);
  return withText ? hits : hits.map(({ description, ...issue }) => issue);
}

/**
 * Checks work that already exists against a decision that was just recorded or changed, so that a
 * new decision reaches the backlog too. Only the flag is recorded: a comment on dozens of old
 * work items at once would be noise. Work someone has already judged keeps its verdict.
 */
export async function flagOpenWork(decision, actor) {
  const inForce = ACTIVE_STATUSES.includes(decision.status);
  const [checks, found] = await Promise.all([repo.checksForDecision(decision.id, 1000), inForce ? openWorkMentioning(decision) : []]);
  const standing = standingChecks(checks);
  // A flag raised for a word the decision no longer watches for has nothing behind it.
  const outdated = standing.filter((check) => check.verdict === 'flagged' && !check.matchedTerms.some((term) => stillWatches(decision, term)));
  const known = new Set(standing.filter((check) => !outdated.includes(check)).map((check) => String(check.issueId)));
  const fresh = found.filter((issue) => !known.has(issue.id));

  await repo.deleteFlags(outdated);
  // Lists show the newest check first, so the work people touched last is recorded last.
  await repo.insertFlags(
    [...fresh].reverse().map((issue) => ({
      decisionId: decision.id,
      issueId: issue.id,
      issueKey: issue.key,
      issueSummary: issue.summary,
      explanation: mentions(decision, issue.terms),
      matchedTerms: issue.terms,
      actor: null,
    }))
  );
  await Promise.all([
    fresh.length ? repo.logEvent(decision.id, 'swept', actor, { flagged: fresh.length }) : null,
    publishStatus([...outdated.map((check) => check.issueId), ...fresh.map((issue) => issue.id)]),
  ]);
  return { found, flagged: fresh.length };
}

/**
 * Goes over the work Jira believes is flagged. Work that is done loses its automatic flags, and
 * every status is written again from the checks we hold: a work item can still carry one from
 * before the app was reinstalled. Returns how many work items were gone over.
 */
export async function tidyFlaggedWork() {
  const flagged = await searchIssues('precedentStatus in (review, conflict)', { asUser: false, max: 100 });
  const done = flagged.filter((issue) => issue.statusCategory === 'done').map((issue) => issue.id);
  await repo.deleteFlags(await repo.checksForIssues(done));
  await publishStatus(flagged.map((issue) => issue.id));
  return flagged.length;
}

const NOTHING_FOUND = { found: [], flagged: 0 };

/**
 * What follows every save: the graph gets its copy, open work is checked, and open pages are told.
 * The decision stands even when one of these fails. `also` names decisions the save changed on
 * the side, such as the one that was replaced.
 */
export async function afterSave(decision, actor, { sweep = true, also = [] } = {}) {
  const [openWork] = await Promise.all([
    sweep
      ? flagOpenWork(decision, actor).catch((error) => {
          console.warn('Could not check open work against', decision.key, error?.message || error);
          return NOTHING_FOUND;
        })
      : NOTHING_FOUND,
    publish([decision, ...also]),
    announce(HUB_CHANNEL),
  ]);
  return openWork;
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
  const everything = issues.flatMap(pastDecisions);
  const found = everything.slice(0, FOUND_MAX);
  const added = await repo.insertCandidates(found.map((candidate) => ({ ...candidate, sourceUrl: issueUrl(site, candidate.issueKey) })));
  return { project: { key: project.key, name: project.name }, read: issues.length, more: more || everything.length > found.length, found: found.length, added };
}
