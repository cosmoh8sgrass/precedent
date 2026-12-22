import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

/**
 * A stand-in for the Forge platform, so the app's own code can be run end to end in a test: a real
 * SQL database for Forge SQL, a map for the key-value store, and a small Jira.
 */
export const calls = [];
export const announced = [];
export const comments = [];

let waiting = null;
const wait = () => (waiting ? new Promise((resolve) => waiting.push(resolve)) : null);

/**
 * Counts how many calls have to happen one after another while `run` works. Calls are held back
 * until the app has nothing left to do without an answer, then all of them are answered at once:
 * that is one round. Nothing is timed, so a slow machine counts the same as a fast one.
 */
export async function roundsDuring(run) {
  waiting = [];
  let rounds = 0;
  let done = false;
  const running = run().finally(() => (done = true));
  while (!done) {
    for (let quiet = 0; quiet < 20; quiet += 1) await new Promise((resolve) => setImmediate(resolve));
    if (!waiting.length) continue;
    rounds += 1;
    for (const answer of waiting.splice(0)) answer();
  }
  waiting = null;
  await running;
  return rounds;
}

const db = new DatabaseSync(':memory:');
// Forge SQL speaks MySQL. These are the few places where the app's statements differ from SQLite.
const dialect = (text) =>
  text
    .replace(/INSERT IGNORE/g, 'INSERT OR IGNORE')
    .replace(/INT PRIMARY KEY AUTO_INCREMENT/g, 'INTEGER PRIMARY KEY AUTOINCREMENT')
    .replace(/,\s*INDEX \w+ \([^)]*\)/g, '')
    .replace(/UNIQUE KEY \w+/g, 'UNIQUE')
    .replace(/ADD COLUMN IF NOT EXISTS/g, 'ADD COLUMN');

const execute = async (text, params) => {
  calls.push(text.trim().split(/\s+/).slice(0, 5).join(' '));
  await wait();
  const statement = db.prepare(dialect(text));
  if (/^\s*select/i.test(text)) return { rows: statement.all(...params) };
  const { changes, lastInsertRowid } = statement.run(...params);
  return { rows: { affectedRows: Number(changes), insertId: Number(lastInsertRowid) } };
};

globalThis.fakeForge = {
  sql: {
    prepare(text) {
      let params = [];
      const statement = { bindParams: (...values) => ((params = values), statement), execute: () => execute(text, params) };
      return statement;
    },
  },
  migrationRunner: {
    steps: [],
    enqueue(_name, text) {
      this.steps.push(text);
      return this;
    },
    async run() {
      for (const text of this.steps) await execute(text, []);
    },
  },
  store: new Map(),
  kvs: {
    get: async (key) => (await wait(), calls.push(`kvs.get ${key}`), structuredClone(fakeForge.store.get(key))),
    set: async (key, value) => (await wait(), calls.push(`kvs.set ${key}`), void fakeForge.store.set(key, structuredClone(value))),
    delete: async (key) => (await wait(), void fakeForge.store.delete(key)),
  },
  installation: 'site-a',
  issues: new Map(),
  /** Set to make some work items invisible to people. */
  hidden: new Set(),
  /** Existing comments by work item key, oldest first. */
  threads: new Map(),
  properties: new Map(),
  /** jira(method, path, body, asUser) returns what Jira would, or undefined for a 404. */
  jira(method, path, body, asUser) {
    const [, id, rest = ''] = path.match(/^\/rest\/api\/3\/issue\/([^/?]+)(.*)$/) || [];
    if (id && rest.startsWith('/properties/')) return fakeForge.properties.set(id, body), {};
    if (id && rest.startsWith('/comment') && method === 'POST') return comments.push({ issue: id, body: JSON.stringify(body) }), { id: String(comments.length) };
    if (id && rest.startsWith('/comment')) {
      const query = new URLSearchParams(path.split('?')[1]);
      const thread = [...(fakeForge.threads.get(id) || [])];
      if (query.get('orderBy') === '-created') thread.reverse();
      return { comments: thread.slice(0, Number(query.get('maxResults'))), total: thread.length };
    }
    if (path.startsWith('/rest/api/3/issue/bulkfetch')) return { issues: body.issueIdsOrKeys.map((wanted) => fakeForge.issues.get(String(wanted))).filter((issue) => issue && !(asUser && fakeForge.hidden.has(issue.key))) };
    if (id) return [...fakeForge.issues.values()].find((issue) => issue.id === id || issue.key === id);
    if (path.startsWith('/rest/api/3/myself')) return { accountId: 'me', displayName: 'Cosmo' };
    if (path.startsWith('/rest/api/3/search/jql')) {
      const byStatus = body.jql.startsWith('precedentStatus in (review, conflict)');
      const found = [...fakeForge.issues.values()].filter((issue) => (byStatus ? ['review', 'conflict'].includes(fakeForge.properties.get(issue.id)?.status) : issue.fields.status.statusCategory.key !== 'done'));
      return { issues: found, isLast: true };
    }
    if (path.startsWith('/rest/api/3/serverInfo')) return { baseUrl: 'https://team.example' };
    return undefined;
  },
};

const respond = (data) => ({ ok: data !== undefined, status: data === undefined ? 404 : 200, json: async () => data, text: async () => (data === undefined ? 'Not found' : JSON.stringify(data)) });
globalThis.fakeForge.client = (who) => ({
  async requestJira(path, { method = 'GET', body } = {}) {
    calls.push(`jira ${who} ${method} ${path.split('?')[0]}`);
    await wait();
    return respond(fakeForge.jira(method, path, body && JSON.parse(body), who === 'user'));
  },
  async requestTeamworkGraph() {
    calls.push('graph');
    await wait();
    return respond({ data: {} });
  },
});

const modules = {
  '@forge/api': `
    export const route = (parts, ...values) => parts.reduce((path, part, i) => path + part + (i < values.length ? (values[i] instanceof URLSearchParams ? values[i] : encodeURIComponent(values[i])) : ''), '');
    export const getAppContext = () => ({ appAri: { appId: 'app' }, environmentAri: { environmentId: 'env' }, installationAri: { installationId: fakeForge.installation } });
    export default { asUser: () => fakeForge.client('user'), asApp: () => fakeForge.client('app') };`,
  '@forge/sql': 'export const { sql, migrationRunner } = fakeForge;',
  '@forge/kvs': 'export const { kvs } = fakeForge;',
  '@forge/realtime': 'export const publishGlobal = async (channel) => (fakeForge.announced.push(channel), {});',
  '@forge/teamwork-graph': 'export const graph = { setObjects: async () => ({ success: true }), deleteObjectsByExternalId: async () => ({}) };',
  '@forge/resolver': 'export default class { handlers = {}; define(name, run) { this.handlers[name] = run; } getDefinitions() { return this.handlers; } }',
};
globalThis.fakeForge.announced = announced;

registerHooks({
  resolve: (specifier, context, next) => (modules[specifier] ? { url: `fake:${specifier}`, shortCircuit: true } : next(specifier, context)),
  load: (url, context, next) => (url.startsWith('fake:') ? { format: 'module', source: modules[url.slice(5)], shortCircuit: true } : next(url, context)),
});

/** Adds a work item to Jira. */
export function addIssue({ id, key, summary, description = '', parent = null, status = 'new' }) {
  fakeForge.issues.set(String(id), {
    id: String(id),
    key,
    fields: { summary, description, project: { id: '1', key: 'PAY', name: 'Payments' }, parent, status: { name: 'To Do', statusCategory: { key: status } }, issuelinks: [], labels: [], components: [] },
  });
}

export const context = { accountId: 'me', cloudId: 'cloud', siteUrl: 'https://team.example', extension: {} };
