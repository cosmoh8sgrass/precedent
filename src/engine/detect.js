import { splitSentences, truncate } from '../util/text.js';

// A label only counts when it opens the sentence and is set off by a colon or a spaced dash.
// Anywhere else these are ordinary words: "decision-making", "expected outcome: ...".
const LABEL = String.raw`^\W*(decision|decided|resolution|outcome|final call|verdict)\s*(?::|\s[-–—]\s)\s*`;

// Phrases people actually use when a call has been made, ordered from most to least explicit.
const PATTERNS = [
  { name: 'explicit', regex: new RegExp(`${LABEL}\\S`, 'i') },
  { name: 'we-decided', regex: /\b(we|i|team|the team|leadership|legal|security|product)(?:['’]ve| have| has)?\s+(decided|agreed|concluded|settled on|signed off on|approved|ruled out)\b/i },
  { name: 'going-with', regex: /\b(we(?:['’]re| are| will|['’]ll)?|let['’]s|team is)\s+(going with|go with|going ahead with|standardi[sz]ing on|sticking with|committing to)\b/i },
  { name: 'policy', regex: /\b(going forward|from now on|as of today|effective immediately),?\s+(we|all|every|no)\b/i },
  { name: 'adr', regex: /\bADR[-\s]?\d+\b/ },
];

// Questions, conditions and hypotheticals read like decisions to a regex but are the opposite.
const NEGATIVE = /\?\s*$|^\W*(?:if|once|until|unless|see|maybe)\b|\b(should we|shall we|have we decided|haven['’]t decided|not decided|undecided|need to decide|to be decided|tbd)\b/i;

/** Every sentence of a text that records a decision: [{ excerpt, pattern }]. */
export function detectDecisions(text) {
  return splitSentences(text).flatMap((sentence) => {
    if (sentence.length < 20 || NEGATIVE.test(sentence)) return [];
    const pattern = PATTERNS.find(({ regex }) => regex.test(sentence));
    return pattern ? [{ excerpt: truncate(sentence, 600), pattern: pattern.name }] : [];
  });
}

/**
 * The first of them, or null. Deliberately conservative: a missed decision costs nothing, while a
 * noisy inbox gets ignored.
 */
export const detectDecision = (text) => detectDecisions(text)[0] || null;

// How a choice is announced in a chat, and what is left of it once it is a rule.
const SAID = String.raw`^(?:we(?:['’]re| are|['’]ll| will)(?: be)?|let['’]s|(?:the )?team is)\s+`;
const AS_RULE = [
  [new RegExp(`${SAID}(?:going with|go with|going ahead with)\\s+`, 'i'), ''],
  [new RegExp(`${SAID}standardi([sz])ing on\\s+`, 'i'), 'standardi$1e on '],
  [new RegExp(`${SAID}sticking with\\s+`, 'i'), 'stick with '],
  [new RegExp(`${SAID}committing to\\s+`, 'i'), 'commit to '],
  [/^(?:going forward|from now on|as of today|effective immediately),?\s+/i, ''],
];

/** Turns a detected sentence into a short working title the user can edit. */
export function suggestTitle(excerpt) {
  const said = String(excerpt || '')
    .replace(new RegExp(LABEL, 'i'), '')
    .replace(/^\s*(so|ok|okay|after discussion|update|fyi)[,:]?\s+/i, '')
    // With or without what led up to it: "After the spike we decided to ...".
    .replace(/^(?:[^.;:]{0,60}?[\s,])?(we|i|team|the team)(?:['’]ve| have| has)?\s+(decided|agreed|concluded)\s+(to|that|on)?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  const cleaned = AS_RULE.reduce((sentence, [pattern, rule]) => sentence.replace(pattern, rule), said);
  // The reason belongs in the record's "why", so the title ends where the reason starts.
  const firstClause = cleaned.split(/\s[—–-]\s|;|\. |,?\s+(?:so that|so|because|since)\s/i)[0] || cleaned;
  const title = truncate(firstClause, 90).replace(/[.,;:]+$/, '');
  return title.charAt(0).toUpperCase() + title.slice(1);
}
