const CHECKED_FIELDS = ['summary', 'description', 'labels', 'Component', 'components', 'Parent', 'IssueParentAssociation', 'Link', 'Epic Link'];

const NEWBORN_MS = 15000;

/**
 * Whether an "updated" event can change which decisions a work item runs into.
 *
 * Status moves, assignee changes and the like cannot. Jira also follows every "created" with an
 * "updated" a few milliseconds later that names no checked field; the created run already
 * checks the item, and letting both run would split one warning into two comments. A real edit
 * made in those first seconds does name its field, so it is still checked.
 *
 * created is the work item's creation time; leave it out when it is not known yet.
 */
export function updateMatters(changelogItems, created = null, now = Date.now()) {
  const changed = (changelogItems || []).map((item) => item.field);
  if (changed.some((field) => CHECKED_FIELDS.includes(field))) return true;
  if (changed.length) return false;
  return !(created && now - Date.parse(created) < NEWBORN_MS);
}
