/**
 * Reads one entry of the scope text a person or an agent typed.
 * Returns { kind, body }: kind is 'global', one of the keywords, or null when the entry is a bare
 * key. A keyword needs a separator after it, so that a key which merely starts with one
 * ("SPACE-12", "EPIC-7") stays a key.
 */
export function parseScopeToken(token) {
  const value = String(token || '').trim();
  if (/^(global|everyone|all|org|organisation|organization|company)$/i.test(value)) return { kind: 'global', body: '' };
  const tagged = value.match(/^(project|space|label|component|issue|epic)(?:\s*[:=]\s*|\s+)(.+)$/i);
  return tagged ? { kind: tagged[1].toLowerCase(), body: tagged[2].trim() } : { kind: null, body: value };
}
