import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';

export const APP_ID = 'da4192a5-dc2d-414c-bf1b-1081ff07d1a9';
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

let cachedSite = null;

/** Remembers where the app lives so background functions can build links back to it. */
export async function rememberSite({ siteUrl, environmentId, cloudId }) {
  const next = { baseUrl: siteUrl || null, environmentId: environmentId || null, cloudId: cloudId || null };
  if (cachedSite && cachedSite.baseUrl === next.baseUrl && cachedSite.environmentId === next.environmentId && cachedSite.cloudId === next.cloudId) {
    return;
  }
  const stored = (await kvs.get(SITE_KEY)) || {};
  const merged = {
    baseUrl: next.baseUrl || stored.baseUrl || null,
    environmentId: next.environmentId || stored.environmentId || null,
    cloudId: next.cloudId || stored.cloudId || null,
  };
  if (JSON.stringify(merged) !== JSON.stringify(stored)) await kvs.set(SITE_KEY, merged);
  cachedSite = merged;
}

export async function getSite() {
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
  cachedSite = stored;
  return stored;
}

export function hubUrl(site, path = '') {
  if (!site?.baseUrl) return null;
  const root = site.environmentId ? `${site.baseUrl}/jira/apps/${APP_ID}/${site.environmentId}` : `${site.baseUrl}/jira/apps/${APP_ID}`;
  return path && site.environmentId ? `${root}/${path}` : root;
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
