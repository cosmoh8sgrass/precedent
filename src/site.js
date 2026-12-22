import api, { getAppContext, route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { installation } from './util/installation.js';

export const AGENT_KEY = 'precedent-agent';
export const AGENT_NAME = 'Precedent';

const SITE_KEY = 'site:context';
const SETTINGS_KEY = 'settings';

export const DEFAULT_SETTINGS = {
  // Flag work that mentions a decision's watch terms as soon as it is created or edited.
  autoFlag: true,
  // Leave a comment on the work item when a new flag is raised.
  autoComment: true,
  // Scan new comments for decision language and queue them in the inbox.
  detectDecisions: true,
};

/** Ids of the running app and environment. Every link into the app is built from them. */
export function appIds() {
  const app = getAppContext();
  return { appId: app.appAri.appId, environmentId: app.environmentAri.environmentId };
}

const cachedSites = new Map();

/** Remembers the site address so background functions can build links back to it. */
export async function rememberSite({ siteUrl, cloudId }) {
  const next = { baseUrl: siteUrl || null, cloudId: cloudId || null };
  const cachedSite = cachedSites.get(installation());
  if (cachedSite && (!next.baseUrl || cachedSite.baseUrl === next.baseUrl) && (!next.cloudId || cachedSite.cloudId === next.cloudId)) return;
  const stored = (await kvs.get(SITE_KEY)) || {};
  const merged = { baseUrl: next.baseUrl || stored.baseUrl || null, cloudId: next.cloudId || stored.cloudId || null };
  if (merged.baseUrl !== stored.baseUrl || merged.cloudId !== stored.cloudId) await kvs.set(SITE_KEY, merged);
  cachedSites.set(installation(), merged);
}

export async function getSite() {
  const cachedSite = cachedSites.get(installation());
  if (cachedSite?.baseUrl) return cachedSite;
  const stored = (await kvs.get(SITE_KEY)) || {};
  if (!stored.baseUrl) {
    // Triggers can fire before anyone has opened the app, so ask Jira for its own address.
    try {
      const response = await api.asApp().requestJira(route`/rest/api/3/serverInfo`, { headers: { Accept: 'application/json' } });
      if (response.ok) stored.baseUrl = (await response.json()).baseUrl || null;
    } catch (error) {
      console.warn('Could not read site base URL', error.message);
    }
  }
  cachedSites.set(installation(), stored);
  return stored;
}

export function hubUrl(site, path = '') {
  if (!site?.baseUrl) return null;
  const { appId, environmentId } = appIds();
  return `${site.baseUrl}/jira/apps/${appId}/${environmentId}${path ? `/${path}` : ''}`;
}

export const decisionUrl = (site, id) => hubUrl(site, `decision/${id}`);
export const issueUrl = (site, key) => (site?.baseUrl ? `${site.baseUrl}/browse/${key}` : null);

export async function getSettings() {
  return { ...DEFAULT_SETTINGS, ...((await kvs.get(SETTINGS_KEY)) || {}) };
}

export async function saveSettings(patch) {
  const next = { ...(await getSettings()) };
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (typeof patch?.[key] === 'boolean') next[key] = patch[key];
  }
  await kvs.set(SETTINGS_KEY, next);
  return next;
}
