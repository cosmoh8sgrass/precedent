import { useCallback, useEffect, useState } from 'react';
import { call } from './api.js';

/**
 * What the app has read so far, kept in memory and in the browser.
 *
 * Every page draws what is here right away and asks the backend in the meantime, so a page someone
 * has seen before never makes them wait. What comes back replaces what was drawn. Entries belong to
 * one person on one site and to one build of the app.
 */
const entries = new Map();
const listeners = new Map();
const inFlight = new Map();

// Younger than this, an entry is drawn without asking again.
const FRESH = 10000;
const KEEP = 7 * 86400000;
const KEEP_MOST = 80;
const FAMILY = 'precedent ';

let prefix = null;
// Goes up with every change someone makes. An answer that was asked for before a change does not
// know about it, so it is thrown away.
let generation = 0;

const keyOf = (name, payload) => (payload ? `${name} ${JSON.stringify(payload)}` : name);

export function openStore(owner) {
  prefix = `${FAMILY}${__BUILD__} ${owner} `;
  try {
    const mine = [];
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(FAMILY)) continue;
      const at = key.startsWith(prefix) ? Number(localStorage.getItem(key).split(' ', 1)[0]) : 0;
      if (Date.now() - at > KEEP) localStorage.removeItem(key);
      else mine.push([at, key]);
    }
    for (const [, key] of mine.sort((a, b) => b[0] - a[0]).slice(KEEP_MOST)) localStorage.removeItem(key);
  } catch {
    // Without browser storage the app only remembers for as long as it is open.
    prefix = null;
  }
}

function entry(key) {
  if (!entries.has(key) && prefix) {
    try {
      const kept = localStorage.getItem(prefix + key);
      if (kept) entries.set(key, { data: JSON.parse(kept.slice(kept.indexOf(' ') + 1)), at: 0 });
    } catch {
      // Unreadable is the same as not there.
    }
  }
  return entries.get(key) || null;
}

function store(key, data, at = Date.now()) {
  const text = JSON.stringify(data);
  const known = entries.get(key);
  const same = known && JSON.stringify(known.data) === text;
  entries.set(key, { data: same ? known.data : data, at });
  if (prefix) {
    try {
      localStorage.setItem(prefix + key, `${Date.now()} ${text}`);
    } catch {
      // Full. It stays in memory.
    }
  }
  if (!same) for (const listener of listeners.get(key) || []) listener();
}

export const peek = (name, payload) => entry(keyOf(name, payload))?.data ?? null;
export const put = (name, payload, data) => store(keyOf(name, payload), data);

const isFresh = (key) => Date.now() - (entry(key)?.at || 0) < FRESH;

/** For a form that will be saved again: what was just read, or else the backend's answer, never something older. */
export const read = (name, payload) => (isFresh(keyOf(name, payload)) ? Promise.resolve(peek(name, payload)) : refresh(name, payload));

/** Changes what is on screen before the backend has confirmed it. Returns a function that puts it back. */
export function edit(name, payload, change) {
  const key = keyOf(name, payload);
  const before = entry(key);
  if (!before) return () => {};
  store(key, change(before.data), before.at);
  return () => store(key, before.data, before.at);
}

/** Asks the backend. Two parts of a page that want the same thing share one request. */
export function refresh(name, payload) {
  const key = keyOf(name, payload);
  if (inFlight.has(key)) return inFlight.get(key);
  const asked = generation;
  const request = call(name, payload)
    .then((data) => {
      if (asked === generation) store(key, data);
      return data;
    })
    .finally(() => {
      if (inFlight.get(key) === request) inFlight.delete(key);
    });
  inFlight.set(key, request);
  return request;
}

/** Reads something ahead of time, unless it was just read. */
export function prefetch(name, payload) {
  if (!isFresh(keyOf(name, payload))) refresh(name, payload).catch(() => {});
}

/** Asks again for everything on screen, and leaves the rest to be asked for when it is opened. */
export function refreshAll() {
  for (const known of entries.values()) known.at = 0;
  inFlight.clear();
  for (const [key, watching] of listeners) {
    if (!watching.size) continue;
    const [name, ...rest] = key.split(' ');
    refresh(name, rest.length ? JSON.parse(rest.join(' ')) : undefined).catch(() => {});
  }
}

/**
 * Sends a change someone made. `preview` may show its effect at once and returns how to undo that
 * if the backend refuses.
 */
export async function change(name, payload, preview) {
  generation += 1;
  const undo = preview?.();
  try {
    return await call(name, payload);
  } catch (error) {
    undo?.();
    throw error;
  } finally {
    generation += 1;
    refreshAll();
  }
}

let hearing = null;

/** For news from the backend. One change can be announced several times in a row; it is read once. */
export function heardOfChange() {
  clearTimeout(hearing);
  hearing = setTimeout(refreshAll, 400);
}

/**
 * The data behind a page: what is known now, and whatever the backend says next.
 * `loading` is only true when there is nothing at all to show.
 */
export function useResolver(name, payload) {
  const key = keyOf(name, payload);
  const [, redraw] = useState(0);
  const [error, setError] = useState(null);

  const reload = useCallback(
    () =>
      refresh(name, payload).then(
        () => setError(null),
        (failure) => setError(failure.message)
      ),
    // The key stands for the name and the payload; the payload itself is a new object every time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key]
  );

  useEffect(() => {
    const watching = listeners.get(key) || new Set();
    listeners.set(key, watching);
    const listener = () => redraw((n) => n + 1);
    watching.add(listener);
    if (!isFresh(key)) reload();
    return () => watching.delete(listener);
  }, [key, reload]);

  const data = entry(key)?.data ?? null;
  // A failed refresh leaves what is already on screen alone.
  return { data, error: data ? null : error, loading: !data && !error, reload };
}
