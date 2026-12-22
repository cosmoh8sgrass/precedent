import api, { route } from '@forge/api';
import { adfToText } from './util/text.js';

const ISSUE_FIELDS = 'summary,description,project,parent,issuelinks,labels,components,issuetype,status,assignee,reporter,created,updated';

const client = (asUser) => (asUser ? api.asUser() : api.asApp());

/**
 * True when Forge is saying the current person has not granted the app access yet. Forge shows
 * its own consent prompt, but only if this error leaves the function, so it is never swallowed.
 */
export const needsConsent = (error) => error?.name === 'NEEDS_AUTHENTICATION_ERR';

async function readJson(response, what) {
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    const error = new Error(`${what} failed with ${response.status}: ${body.slice(0, 300)}`);
    error.status = response.status;
    error.body = body;
    throw error;
  }
  // Some writes (creating a link, for one) answer 201 with nothing in the body.
  const body = await response.text();
  return body ? JSON.parse(body) : null;
}

function simplifyIssue(raw) {
  const f = raw.fields || {};
  const links = (f.issuelinks || [])
    .map((link) => {
      // "inward" of a Blocks link reads "is blocked by": the other issue blocks this one.
      const other = link.inwardIssue || link.outwardIssue;
      if (!other) return null;
      const phrase = link.inwardIssue ? link.type?.inward : link.type?.outward;
      return {
        id: String(other.id),
        key: other.key,
        summary: other.fields?.summary || '',
        relation: /blocked by/i.test(phrase || '') ? 'blocker' : 'linked',
        phrase: phrase || 'relates to',
      };
    })
    .filter(Boolean);
  return {
    id: String(raw.id),
    key: raw.key,
    summary: f.summary || '',
    description: adfToText(f.description),
    type: f.issuetype?.name || '',
    status: f.status?.name || '',
    statusCategory: f.status?.statusCategory?.key || '',
    project: f.project ? { id: String(f.project.id), key: f.project.key, name: f.project.name } : null,
    parent: f.parent ? { id: String(f.parent.id), key: f.parent.key, summary: f.parent.fields?.summary || '' } : null,
    labels: f.labels || [],
    components: (f.components || []).map((c) => c.name),
    links,
    assignee: f.assignee?.accountId || null,
    reporter: f.reporter?.accountId || null,
    created: f.created || null,
    updated: f.updated || null,
  };
}

export async function getIssue(idOrKey, { asUser = false, fields = ISSUE_FIELDS } = {}) {
  const response = await client(asUser).requestJira(route`/rest/api/3/issue/${idOrKey}?fields=${fields}`, {
    headers: { Accept: 'application/json' },
  });
  return simplifyIssue(await readJson(response, `Reading issue ${idOrKey}`));
}

/** The newest comments, oldest of them first. A long discussion settles at its end. */
export async function getComments(idOrKey, { asUser = false, max = 50 } = {}) {
  const response = await client(asUser).requestJira(
    route`/rest/api/3/issue/${idOrKey}/comment?maxResults=${max}&orderBy=-created`,
    { headers: { Accept: 'application/json' } }
  );
  const data = await readJson(response, `Reading comments of ${idOrKey}`);
  return (data.comments || []).map(toComment).reverse();
}

export async function addComment(idOrKey, adfBody, { asUser = false } = {}) {
  const response = await client(asUser).requestJira(route`/rest/api/3/issue/${idOrKey}/comment`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    // On a service space a plain comment goes to the customer. This marks it as an internal
    // note there; other spaces ignore the property.
    body: JSON.stringify({ body: adfBody, properties: [{ key: 'sd.public.comment', value: { internal: true } }] }),
  });
  return readJson(response, `Commenting on ${idOrKey}`);
}

export async function setIssueProperty(idOrKey, key, value) {
  const response = await api.asApp().requestJira(route`/rest/api/3/issue/${idOrKey}/properties/${key}`, {
    method: 'PUT',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  });
  await readJson(response, `Setting ${key} on ${idOrKey}`);
}

export async function createIssue(fields, { asUser = true } = {}) {
  const response = await client(asUser).requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  return readJson(response, 'Creating issue');
}

export async function linkIssues(typeName, inwardKey, outwardKey, { asUser = true } = {}) {
  const response = await client(asUser).requestJira(route`/rest/api/3/issueLink`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: { name: typeName }, inwardIssue: { key: inwardKey }, outwardIssue: { key: outwardKey } }),
  });
  return readJson(response, 'Linking issues');
}

export async function getProject(idOrKey, { asUser = true } = {}) {
  const response = await client(asUser).requestJira(route`/rest/api/3/project/${idOrKey}`, {
    headers: { Accept: 'application/json' },
  });
  return readJson(response, `Reading project ${idOrKey}`);
}

export async function searchIssues(jql, { asUser = true, max = 25, fields = 'summary,status,issuetype,project' } = {}) {
  const response = await client(asUser).requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ jql, maxResults: max, fields: fields.split(',') }),
  });
  const data = await readJson(response, 'Searching issues');
  return (data.issues || []).map(toRow);
}

const toRow = (issue) => ({
  id: String(issue.id),
  key: issue.key,
  summary: issue.fields?.summary || '',
  status: issue.fields?.status?.name || '',
  statusCategory: issue.fields?.status?.statusCategory?.key || '',
  type: issue.fields?.issuetype?.name || '',
  projectKey: issue.fields?.project?.key || '',
  description: adfToText(issue.fields?.description),
});

const toComment = (c) => ({
  id: String(c.id),
  author: c.author?.accountId || null,
  authorName: c.author?.displayName || 'Unknown',
  byApp: c.author?.accountType === 'app',
  restricted: Boolean(c.visibility),
  created: c.created,
  text: adfToText(c.body),
});

/**
 * Work items with their comments, for reading what was said on them. Jira returns only the first
 * comments of a long thread with a search, so those threads are read in full afterwards.
 */
export async function searchDiscussions(jql, { asUser = true, max = 50 } = {}) {
  const response = await client(asUser).requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ jql, maxResults: max, fields: ['summary', 'description', 'comment', 'reporter', 'created'] }),
  });
  const data = await readJson(response, 'Searching discussions');
  const issues = await Promise.all(
    (data.issues || []).map(async ({ id, key, fields }) => {
      const returned = fields.comment?.comments || [];
      const partial = (fields.comment?.total || 0) > returned.length;
      return {
        id: String(id),
        key,
        summary: fields.summary || '',
        description: adfToText(fields.description),
        reporter: fields.reporter?.accountId || null,
        created: fields.created || null,
        comments: partial ? await getComments(id, { asUser, max: 100 }) : returned.map(toComment),
      };
    })
  );
  return { issues, more: data.isLast === false };
}

const BULK_FETCH_MAX = 100;

/**
 * The work items with the given ids, without the ones the reader may not see and the ones that no
 * longer exist. A search for "issue in (...)" would not do: it fails outright on the first id that
 * is gone.
 */
export async function getIssues(ids, { asUser = true, fields = 'summary,description' } = {}) {
  const batches = [];
  for (let start = 0; start < ids.length; start += BULK_FETCH_MAX) batches.push(ids.slice(start, start + BULK_FETCH_MAX));
  const found = await Promise.all(
    batches.map(async (batch) => {
      const response = await client(asUser).requestJira(route`/rest/api/3/issue/bulkfetch`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ issueIdsOrKeys: batch, fields: fields.split(',') }),
      });
      const data = await readJson(response, 'Reading issues');
      return (data?.issues || []).map(toRow);
    })
  );
  return found.flat();
}

/** Of the given work item ids, the ones the current person can open, as a Set of ids. */
export const visibleIssueIds = async (ids) => new Set((await getIssues(ids, { fields: 'summary' })).map((issue) => issue.id));

/** The person using the app right now. Asking is also what triggers Forge's consent prompt. */
export async function whoAmI() {
  const response = await api.asUser().requestJira(route`/rest/api/3/myself`, { headers: { Accept: 'application/json' } });
  if (!response.ok) return null;
  const me = await response.json();
  return { accountId: me.accountId, name: me.displayName || '' };
}

/**
 * Asks Jira, as the app, whether a given person may see a work item or a space. Used when a
 * request arrives without a usable user token, so the app never shows someone work that Jira
 * itself would hide from them.
 */
export async function canBrowse(accountId, { issueKey = null, projectKey = null }) {
  if (!accountId || (!issueKey && !projectKey)) return false;
  const params = new URLSearchParams({ accountId, maxResults: '5' });
  if (issueKey) params.set('issueKey', issueKey);
  else params.set('projectKey', projectKey);
  const response = await api.asApp().requestJira(route`/rest/api/3/user/viewissue/search?${params}`, { headers: { Accept: 'application/json' } });
  const people = await readJson(response, 'Checking who can see this');
  return (people || []).some((person) => person.accountId === accountId);
}

export const text = (value) => ({ type: 'text', text: value });
export const strong = (value) => ({ type: 'text', text: value, marks: [{ type: 'strong' }] });
export const link = (value, href) => ({ type: 'text', text: value, marks: [{ type: 'link', attrs: { href } }] });
export const paragraph = (...content) => ({ type: 'paragraph', content: content.filter(Boolean) });
export const doc = (...content) => ({ type: 'doc', version: 1, content });
export const panel = (panelType, ...content) => ({ type: 'panel', attrs: { panelType }, content });

/** Display names and avatars for a set of account ids: { [accountId]: { name, avatar } }. */
export async function getUsers(accountIds, { asUser = true } = {}) {
  const ids = [...new Set(accountIds.filter(Boolean))].slice(0, 100);
  if (!ids.length) return {};
  const params = new URLSearchParams();
  for (const id of ids) params.append('accountId', id);
  params.set('maxResults', String(ids.length));
  const response = await client(asUser).requestJira(route`/rest/api/3/user/bulk?${params}`, { headers: { Accept: 'application/json' } });
  const data = await readJson(response, 'Reading users');
  return Object.fromEntries((data.values || []).map((u) => [u.accountId, { name: u.displayName || 'Unknown person', avatar: u.avatarUrls?.['24x24'] || null }]));
}
