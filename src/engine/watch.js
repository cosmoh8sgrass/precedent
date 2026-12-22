import { findTerm, tokenize } from '../util/text.js';
import { canonical, conceptsIn, familiesOf, namesIn } from './concepts.js';

/**
 * What a decision keeps an eye on, and whether a text runs into it.
 *
 * Beyond the watch terms someone typed, a decision also watches what it rejected, and the other
 * members of the same family: ruling out MongoDB says something about Couchbase too. What the
 * decision itself chose is never watched. A mention that moves away from the thing ("remove the
 * Facebook SDK") is kept apart from one that moves towards it.
 */

const NEGATION = /\b(?:no|not|never|nothing|nor|without|cannot|\w+n['’]t|instead of|rather than)\b/i;
const sentencesOf = (text) => String(text || '').split(/(?<=[.!?;])\s+|\n+/).filter(Boolean);

// "We no longer use Jenkins, we use GitHub Actions" rules out one thing and chooses another. Each
// half is read by itself. "No service may add a cache, or use MongoDB" stays whole.
const NEXT_CLAUSE = /,?\s+but\s+(?!not\b)|,\s+(?=(?!(?:or|nor|and)\b)(?:\w+\s+){1,3}(?:use|uses|build|builds|run|runs|keep|keeps|stay|stays|go|goes|pick|picks)\b)/i;
const clausesOf = (text) => sentencesOf(text).flatMap((sentence) => sentence.split(NEXT_CLAUSE));

/** Whether two names are one thing: "Postgres" and "PostgreSQL", "React" and "React.js". */
function sameThing(a, b) {
  const [short, long] = [canonical(a), canonical(b)].map((name) => name.replace(/[ .]/g, '')).sort((x, y) => x.length - y.length);
  return short === long || (short.length > 3 && long.startsWith(short) && long.length - short.length < 4);
}

const guards = new WeakMap();

/**
 * own: the watch terms. rejected: phrases for alternatives that were turned down. families: which
 * families are watched, each with the name that put it there. kept: names the decision settled on.
 * keptWords: the words it uses for what should happen.
 */
function guardOf(decision) {
  if (guards.has(decision)) return guards.get(decision);
  const families = new Map();
  const watch = (written) => {
    const named = familiesOf(written);
    // The narrowest name explains a family best: "nosql" stands for four of them, "document store" for one.
    for (const family of named) if (!families.has(family) || familiesOf(families.get(family)).length > named.length) families.set(family, written);
  };
  const kept = [];
  const keptWords = new Set();

  for (const term of decision.watchTerms) for (const { written } of conceptsIn(term)) watch(written);
  for (const { option } of decision.alternatives || []) for (const { written } of conceptsIn(option)) watch(written);
  for (const sentence of [...clausesOf(decision.title), ...clausesOf(decision.statement)]) {
    const turn = sentence.search(NEGATION);
    if (turn < 0) for (const word of tokenize(sentence)) keptWords.add(word);
    for (const { written, start } of conceptsIn(sentence)) {
      if (turn < 0) kept.push(written);
      else if (start > turn) watch(written);
    }
  }

  // One word is too little to go on: "email" as a rejected alternative would flag half the backlog.
  // A single product name is already covered by its family.
  const rejected = (decision.alternatives || []).map(({ option }) => String(option || '').trim()).filter((option) => new Set(tokenize(option)).size > 1);
  const guard = { own: decision.watchTerms, rejected, families, kept, keptWords };
  guards.set(decision, guard);
  return guard;
}

const familyWatched = (guard, written) => {
  if (guard.kept.some((name) => sameThing(name, written))) return null;
  return familiesOf(written).find((family) => guard.families.has(family)) || null;
};

// A verb that takes something away or keeps it out, then the thing itself a few words on. A word
// such as "with" or "to" in between starts the part of the sentence about what comes instead.
const AWAY =
  /\b(?:remov\w+|remove|drop|dropping|delet\w+|retir\w+|replac\w+|get(?:ting)? rid of|uninstall\w*|deprecat\w+|sunset\w*|decommission\w*|eliminat\w+|disabl\w+|turn(?:ing)? off|clean(?:ing)? up|ban|bans|banned|banning|block\w*|prevent\w*|forbid\w*|refus\w+|reject\w*|disallow\w*|mask\w*|redact\w*|hid(?:e|ing)|detect\w*|cap|limit\w*|(?:alert|warn|notify|fail)\w*(?: \w+){0,2} (?:when|if|on|about))\b((?:\s+\S+){0,7})\s*$/i;
const INSTEAD = /\b(?:with|into|to|onto|us(?:e|ing)|via|for|by|so|because|(?:and|then) (?:add|use|move|switch|build|start|adopt|introduce|store|keep|put|save|write|run|create|go|set up|bring|try))\b/i;
const NOT_THIS = /\b(?:no|not|never|nor|without|instead of|rather than|no longer|stop(?:ping)? using|avoid\w*|\w+n['’]t)\b(?:\s+[^\s,]+){0,3}\s*$/i;
const MOVE = /\b(?:mov\w+|migrat\w+|switch\w*|convert\w*|port\w*|turn\w*|rebuil\w+|rewrit\w+|shift\w*|transition\w*|swap\w*)\b/i;
const PULL = /\b(?:tak\w+|pull\w*|rip\w*|strip\w*)\b(?:\s+\S+){0,4}\s*$/i;

const STOPS = ['. ', '! ', '? ', '; ', '\n'];

/** Whether one mention is about leaving the thing behind or keeping it out. */
function movesAway(text, { start, end }, guard) {
  const from = Math.max(0, ...STOPS.map((stop) => text.lastIndexOf(stop, start - 1)));
  const ends = STOPS.map((stop) => text.indexOf(stop, end)).filter((at) => at >= 0);
  const before = text.slice(from, start);
  const after = text.slice(end, ends.length ? Math.min(...ends) : undefined);

  if (NOT_THIS.test(before)) return true;
  const away = before.match(AWAY);
  // "Drop the tracking SDK into the app" adds it.
  if (away && !INSTEAD.test(away[1]) && !(/^drop/i.test(away[0]) && /^\s*(?:in|into|onto)\b/i.test(after))) return true;
  if (PULL.test(before) && /^(?:\s+\S+){0,2}\s+(?:out|off|away)\b/i.test(after)) return true;
  if (MOVE.test(before)) {
    if (/\b(?:from|off|off of|away from|out of)(?:\s+(?!(?:into|onto|to|with|by)\b)\S+){0,2}\s*$/i.test(before)) return true;
    // Moving it into what the decision chose is following the decision.
    const target = after.match(/\b(?:into|to|with|as|onto)\b(.*)$/i);
    if (target && !INSTEAD.test(before) && tokenize(target[1]).some((word) => guard.keptWords.has(word))) return true;
  }
  return false;
}

/** Whether words are what the decision asks for, so that finding them says nothing against a work item. */
export function asksFor(decision, words) {
  const { kept, keptWords } = guardOf(decision);
  return kept.some((name) => sameThing(name, words)) || tokenize(words).every((word) => keptWords.has(word));
}

/** A text prepared once and then compared with every decision. The title says what the work is; the body also describes how things are today. */
export function readText(title, body) {
  return [title || '', body || ''].map((text) => ({ text, concepts: conceptsIn(text) }));
}

/**
 * What in a text runs into a decision: { terms, leaving }.
 * terms are the mentions that may go against it. leaving are the ones that move away from what it
 * rules out, which is what following a decision looks like.
 */
export function signalOf(decision, reading) {
  const guard = guardOf(decision);
  const found = new Map();
  const note = (name, part, mention) => {
    const entry = found.get(canonical(name)) || { name, mentions: [[], []] };
    entry.mentions[part].push(mention);
    found.set(canonical(name), entry);
  };
  reading.forEach(({ text, concepts }, part) => {
    for (const term of [...guard.own, ...guard.rejected]) for (const mention of findTerm(text, term)) note(term, part, mention);
    for (const mention of concepts) {
      const overlaps = [...found.values()].some(({ mentions }) => mentions[part].some((known) => known.start < mention.end && mention.start < known.end));
      if (!overlaps && familyWatched(guard, mention.written)) note(mention.written, part, mention);
    }
  });

  const terms = [];
  const leaving = [];
  const left = new Set();
  // Names in the title come first, because the title settles what the rest of the text is about.
  for (const { name, mentions } of [...found.values()].sort((a, b) => Number(!a.mentions[0].length) - Number(!b.mentions[0].length))) {
    const part = mentions[0].length ? 0 : 1;
    // Removing something the decision wants is not moving away from what it rules out.
    const wanted = tokenize(name).every((word) => guard.keptWords.has(word));
    const away = !wanted && mentions[part].every((mention) => movesAway(reading[part].text, mention, guard));
    if (away && part === 0) for (const family of familiesOf(name)) left.add(family);
    (away || (part === 1 && familiesOf(name).some((family) => left.has(family))) ? leaving : terms).push(name);
  }
  return { terms, leaving };
}

/** Why a term counts when it is not one of the watch terms, to finish "mentions X, ...". Null when it is one. */
export function reasonFor(decision, term) {
  const guard = guardOf(decision);
  const same = (other) => canonical(other) === canonical(term);
  if (guard.own.some(same)) return null;
  if (guard.rejected.some(same)) return 'an alternative that was turned down';
  const family = familyWatched(guard, term);
  if (!family) return null;
  const like = guard.families.get(family);
  if (sameThing(like, term)) return 'an alternative that was turned down';
  return isKind(like, family) ? `counts as ${like}` : `${family} like ${like}`;
}

/** Whether a watch term names the kind itself ("nosql", "document store") and not one example of it ("mongodb"). */
const isKind = (term, family) => familiesOf(term).length > 1 || tokenize(family).slice(0, -1).some((word) => tokenize(term).includes(word));

/** Terms as a person should read them: “clickhouse” (a data warehouse like snowflake). */
export const describeTerms = (decision, terms) =>
  terms.map((term) => {
    const reason = reasonFor(decision, term);
    return reason ? `"${term}" (${reason})` : `"${term}"`;
  });

/** What a decision watches beyond its own words: [{ family, like, names }]. */
export function alsoWatched(decision) {
  const guard = guardOf(decision);
  return [...guard.families]
    .map(([family, like]) => ({ family, like, names: namesIn(family).filter((name) => familyWatched(guard, name) && !guard.own.some((term) => sameThing(term, name))) }))
    .filter(({ names }) => names.length);
}

/** Whether the decision would still react to a term it once flagged. */
export function stillWatches(decision, term) {
  const guard = guardOf(decision);
  return [...guard.own, ...guard.rejected].some((other) => canonical(other) === canonical(term)) || Boolean(familyWatched(guard, term));
}

/** Everything worth searching the backlog for, the terms someone chose first. */
export function searchTerms(decision, max) {
  const guard = guardOf(decision);
  const related = [...guard.families.keys()].flatMap(namesIn).filter((name) => familyWatched(guard, name));
  return [...new Map([...guard.own, ...guard.rejected, ...related].map((term) => [canonical(term), term])).values()].slice(0, max);
}
