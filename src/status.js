import * as repo from './db/repo.js';
import { standingChecks, statusFrom } from './engine/pressure.js';
import { setIssueProperty } from './jira.js';
import { HUB_CHANNEL, announce, issueChannel } from './live.js';

const PROPERTY = 'precedent';
const REQUESTS_AT_ONCE = 20;
// A sweep over the whole backlog is not something anyone is watching one work item for.
const ANNOUNCE_MAX = 25;

/**
 * Writes where each work item stands onto the work item itself, as a property Jira indexes. That
 * is what makes it usable outside this app: in a filter, on a board, in an automation rule, and in
 * the workflow validator. The checks in the database stay the source of truth, so a write that
 * fails is only logged; the daily sweep repairs it.
 *
 * Every change to a check ends up here, so this is also where open pages are told about it.
 */
export async function publishStatus(issueIds) {
  const ids = [...new Set(issueIds.filter(Boolean).map(String))];
  if (!ids.length) return;
  await Promise.all([writeStatuses(ids), announce(HUB_CHANNEL, ...ids.slice(0, ANNOUNCE_MAX).map(issueChannel))]);
}

async function writeStatuses(ids) {
  try {
    const checks = standingChecks(await repo.checksForIssues(ids));
    for (let start = 0; start < ids.length; start += REQUESTS_AT_ONCE) {
      await Promise.all(
        ids.slice(start, start + REQUESTS_AT_ONCE).map((id) =>
          setIssueProperty(id, PROPERTY, statusFrom(checks.filter((c) => String(c.issueId) === id))).catch((error) => {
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
  await writeStatuses(ids);
  return ids.length;
}
