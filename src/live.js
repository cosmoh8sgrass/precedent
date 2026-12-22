import { publishGlobal } from '@forge/realtime';

/**
 * Tells open pages that something changed, so they look again right away instead of asking every
 * few seconds. The message says only that: what changed is read back through a resolver, which
 * checks who is asking.
 */
export const issueChannel = (issueId) => `issue-${issueId}`;
export const HUB_CHANNEL = 'decisions';

export async function announce(...channels) {
  await Promise.all(
    [...new Set(channels)].map((channel) =>
      publishGlobal(channel, JSON.stringify({ at: Date.now() })).then(
        (result) => {
          if (result?.errors?.length) console.warn('Could not announce a change', channel, JSON.stringify(result.errors).slice(0, 300));
        },
        // Pages also refresh on focus, so a missed message delays an update and loses nothing.
        (error) => console.warn('Could not announce a change', channel, error?.message || error)
      )
    )
  );
}
