import * as repo from './db/repo.js';
import { standingChecks, statusFrom } from './engine/pressure.js';
import { setIssueProperty } from './jira.js';

const PROPERTY = 'precedent';
const REQUESTS_AT_ONCE = 8;

/**
 * Writes where each work item stands onto the work item itself, as a property Jira indexes. That
 * is what makes it usable outside this app: in a filter, on a board, in an automation rule, and in
 * the workflow validator. The checks in the database stay the source of truth, so a write that
 * fails is only logged; the daily sweep repairs it.
 */
export async function publishStatus(issueIds) {
  const ids = [...new Set(issueIds.filter(Boolean).map(String))];
  if (!ids.length) return;
  try {
    const checks = standingChecks(await repo.checksForIssues(ids));
    const decisions = await repo.getDecisions([...new Set(checks.map((c) => c.decisionId))]);
    for (let start = 0; start < ids.length; start += REQUESTS_AT_ONCE) {
      await Promise.all(
        ids.slice(start, start + REQUESTS_AT_ONCE).map((id) =>
          setIssueProperty(id, PROPERTY, statusFrom(checks.filter((c) => String(c.issueId) === id), decisions)).catch((error) => {
            // A work item that was deleted since has nowhere to write to.
            if (error.status !== 404) console.warn('Could not publish the status of a work item', error.message);
          })
        )
      );
    }
  } catch (error) {
    console.warn('Could not publish work item statuses', error?.message || error);
  }
}

/** Every work item that has ever been checked, for the daily repair. */
export async function publishAllStatuses() {
  const ids = await repo.checkedIssueIds();
  await publishStatus(ids);
  return ids.length;
}
