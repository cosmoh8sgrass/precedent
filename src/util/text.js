const STOPWORDS = new Set(
  (
    'a an and are as at be been but by can could did do does for from had has have he her his how i if in into is it its ' +
    'may might more most must my no not of on or our should so some such than that the their them then there these they ' +
    'this those to too up us use used using was we were what when where which who why will with would you your also all ' +
    'any each new need needs via per about after before over under out get make add added adding'
  ).split(' ')
);

// Stems only need to agree between query and document, not be real words: "services", "service"
// and "serviced" must all land on the same string.
function stem(token) {
  let word = token;
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) word = word.slice(0, -1);
  if (word.length > 5 && word.endsWith('ing')) word = word.slice(0, -3);
  else if (word.length > 4 && word.endsWith('ed')) word = word.slice(0, -2);
  if (word.length > 4 && word.endsWith('e')) word = word.slice(0, -1);
  return word;
}

/** Meaningful words of a text, each with the stem used for matching and the word as written. */
function words(text) {
  if (!text) return [];
  return String(text)
    .toLowerCase()
    // Marks are kept with letters: scripts such as Devanagari write their vowels as marks, and
    // dropping them would cut every word into pieces.
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N}+#.\s/_-]/gu, ' ')
    .split(/[\s/_-]+/)
    .map((raw) => raw.replace(/^[.]+|[.]+$/g, ''))
    .map((word) => ({ word, stem: stem(word) }))
    .filter(({ word, stem: s }) => s.length > 1 && !STOPWORDS.has(word) && !STOPWORDS.has(s));
}

export const tokenize = (text) => words(text).map((w) => w.stem);

function termFrequencies(tokens) {
  const tf = new Map();
  for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
  return tf;
}

/**
 * Ranks documents against a query with BM25.
 * docs: [{ id, text }]. Returns [{ id, score, terms }] sorted by score, zero-score docs dropped.
 */
export function rank(queryText, docs, { k1 = 1.4, b = 0.75 } = {}) {
  const prepared = docs.map((d) => {
    const tokens = tokenize(d.text);
    return { id: d.id, tf: termFrequencies(tokens), length: tokens.length };
  });
  const total = prepared.length;
  if (!total) return [];
  const avgLength = prepared.reduce((sum, d) => sum + d.length, 0) / total || 1;
  // Matching happens on stems, but people are shown the word they actually wrote.
  const written = new Map();
  for (const { stem: s, word } of words(queryText)) if (!written.has(s)) written.set(s, word);
  const queryTerms = [...written.keys()];

  const documentFrequency = new Map();
  for (const term of queryTerms) {
    let count = 0;
    for (const d of prepared) if (d.tf.has(term)) count += 1;
    documentFrequency.set(term, count);
  }

  const results = [];
  for (const d of prepared) {
    let score = 0;
    const terms = [];
    for (const term of queryTerms) {
      const frequency = d.tf.get(term);
      if (!frequency) continue;
      const n = documentFrequency.get(term);
      const idf = Math.log(1 + (total - n + 0.5) / (n + 0.5));
      score += (idf * frequency * (k1 + 1)) / (frequency + k1 * (1 - b + (b * d.length) / avgLength));
      terms.push(written.get(term));
    }
    if (score > 0) results.push({ id: d.id, score, terms });
  }
  return results.sort((x, y) => y.score - x.score);
}

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A pattern for one term, as a whole word or phrase, in any case.
 * \b is not used because terms such as "c++" or "node.js" end in non-word characters.
 * "real-time", "real time" and "realtime" are the same term. A term also matches its plural. "es"
 * is only tried after the endings that take it, so that "go" does not match "goes" and "us" does
 * not match "uses".
 */
function patternFor(term, between = '[\\s_-]{0,3}') {
  const lower = term.toLowerCase();
  const plural = !/[a-z]$/.test(lower) ? '' : lower.length > 2 && /(s|x|z|ch|sh)$/.test(lower) ? '(?:es)?' : 's?';
  return lower.split(/[\s_-]+/).filter(Boolean).map(escapeRegExp).join(between) + plural;
}

// People do not write a phrase the way it was typed into a list: "skip sign-off" becomes "skipping
// the final sign-off". Up to two words may come in between, and the first word may be inflected.
const NEARBY = "(?:[\\s_-]{0,3}|(?:\\s+[\\w'’-]+){1,2}\\s+)";

function patternForPhrase(term) {
  const [first, ...rest] = term.toLowerCase().split(/[\s_-]+/).filter(Boolean);
  if (!rest.length || !/^[a-z]{4,}$/.test(first)) return patternFor(term, rest.length ? NEARBY : undefined);
  const base = first.replace(/e$/, '');
  return `${base}(?:e?s|e?d|e|${base.at(-1)}?(?:ed|ing))?${NEARBY}${patternFor(rest.join(' '), NEARBY)}`;
}

const wholeWord = (pattern) => new RegExp(`(?<![a-z0-9])(?:${pattern})(?![a-z0-9])`, 'gi');

/** One pattern for a fixed list of terms, longest first, so "mongodb atlas" is not cut down to "mongodb". */
export const patternForAll = (terms) => wholeWord([...terms].sort((x, y) => y.length - x.length).map((term) => patternFor(term)).join('|'));

/** Every place a pattern matches: [{ written, start, end }]. */
export const mentionsOf = (text, pattern) => [...text.matchAll(pattern)].map((m) => ({ written: m[0], start: m.index, end: m.index + m[0].length }));

const patterns = new Map();

/** Every place one term is mentioned in a text. */
export function findTerm(text, raw) {
  const term = String(raw || '').trim();
  if (!text || term.length < 2) return [];
  if (!patterns.has(term)) {
    if (patterns.size > 5000) patterns.clear();
    patterns.set(term, wholeWord(patternForPhrase(term)));
  }
  return mentionsOf(text, patterns.get(term));
}

/** Flattens Atlassian Document Format into plain text. Also accepts plain strings. */
export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  const parts = [];
  const walk = (n) => {
    if (!n) return;
    if (Array.isArray(n)) return n.forEach(walk);
    // Jira and Confluence have a native "decision" block; label it so it reads as one in plain text.
    if (n.type === 'decisionItem') parts.push('Decision: ');
    if (n.type === 'text' && n.text) parts.push(n.text);
    else if (n.type === 'mention' && n.attrs?.text) parts.push(n.attrs.text);
    else if (n.type === 'inlineCard' && n.attrs?.url) parts.push(n.attrs.url);
    else if (n.type === 'hardBreak') parts.push('\n');
    if (n.content) walk(n.content);
    if (['paragraph', 'heading', 'listItem', 'blockquote', 'codeBlock', 'decisionItem', 'taskItem'].includes(n.type)) {
      parts.push('\n');
    }
  };
  walk(node);
  return parts
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function splitSentences(text) {
  return String(text || '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function truncate(text, max) {
  const value = String(text || '');
  return value.length <= max ? value : `${value.slice(0, max - 1).trimEnd()}…`;
}

export function parseList(value) {
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
  if (!value) return [];
  return String(value)
    .split(/[,;\n]+/)
    .map((v) => v.trim())
    .filter(Boolean);
}

export function parseJson(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}
