import api, { route } from '@forge/api';
import { adfToText } from './util/text.js';

const ISSUE_FIELDS = 'summary,description,project,parent,issuelinks,labels,components,issuetype,status,assignee,reporter,created,updated';

const client = (asUser) => (asUser ? api.asUser() : api.asApp());

async function readJson(response, what) {
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    const error = new Error(`${what} failed with ${response.status}: ${body.slice(0, 300)}`);
    error.status = response.status;
    throw error;
  }
  return response.status === 204 ? null : response.json();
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

export async function getIssue(idOrKey, { asUser = false } = {}) {
  const response = await client(asUser).requestJira(route`/rest/api/3/issue/${idOrKey}?fields=${ISSUE_FIELDS}`, {
    headers: { Accept: 'application/json' },
  });
  return simplifyIssue(await readJson(response, `Reading issue ${idOrKey}`));
}

export async function getComments(idOrKey, { asUser = false, max = 50 } = {}) {
  const response = await client(asUser).requestJira(
    route`/rest/api/3/issue/${idOrKey}/comment?maxResults=${max}&orderBy=created`,
    { headers: { Accept: 'application/json' } }
  );
  const data = await readJson(response, `Reading comments of ${idOrKey}`);
  return (data.comments || []).map((c) => ({
    id: String(c.id),
    author: c.author?.accountId || null,
    authorName: c.author?.displayName || 'Unknown',
    created: c.created,
    text: adfToText(c.body),
  }));
}

export async function addComment(idOrKey, adfBody, { asUser = false } = {}) {
  const response = await client(asUser).requestJira(route`/rest/api/3/issue/${idOrKey}/comment`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: adfBody }),
  });
  return readJson(response, `Commenting on ${idOrKey}`);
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
  return (data.issues || []).map((issue) => ({
    id: String(issue.id),
    key: issue.key,
    summary: issue.fields?.summary || '',
    status: issue.fields?.status?.name || '',
    statusCategory: issue.fields?.status?.statusCategory?.key || '',
    type: issue.fields?.issuetype?.name || '',
    projectKey: issue.fields?.project?.key || '',
  }));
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
