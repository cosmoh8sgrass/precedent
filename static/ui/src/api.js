import { invoke, router, rovo, showFlag } from '@forge/bridge';

/** Calls a backend resolver and unwraps its { ok, data | error } envelope. */
export async function call(name, payload = {}) {
  const result = await invoke(name, payload);
  if (!result?.ok) throw new Error(result?.error || 'Something went wrong. Please try again.');
  return result.data;
}

let session = null;

/** Where the app is installed and what it is called there. It comes with the first answer of every page. */
export function setSession(next) {
  session = next;
}

/** Opens Rovo chat on the Precedent agent with a prompt already sent. */
export async function askAgent(prompt) {
  try {
    await rovo.open({ type: 'forge', agentName: session.agent.name, agentKey: session.agent.key, prompt });
    return true;
  } catch {
    notify('Rovo chat could not be opened', 'error', 'Check that Rovo is turned on for this site, then try again.');
    return false;
  }
}

export const rovoEnabled = () => rovo.isEnabled();

export const hubUrl = (path = '') => `${session.siteUrl}/jira/apps/${session.appId}/${session.environmentId}${path}`;
export const issueUrl = (key) => `${session.siteUrl}/browse/${key}`;
export const searchUrl = (jql) => `${session.siteUrl}/issues/?jql=${encodeURIComponent(jql)}`;

export const openInNewTab = (url) => router.open(url);

export function notify(title, type = 'success', description) {
  showFlag({ id: `precedent-${Date.now()}`, title, description, type, isAutoDismiss: true });
}
