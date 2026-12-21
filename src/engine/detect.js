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

// Questions and hypotheticals read like decisions to a regex but are the opposite.
const NEGATIVE = /\?\s*$|\b(should we|shall we|have we decided|haven['’]t decided|not decided|undecided|need to decide|to be decided|tbd)\b/i;

/**
 * Looks for the sentence in a comment or description that records a decision.
 * Returns { excerpt, pattern } or null. Deliberately conservative: a missed decision costs
 * nothing, while a noisy inbox gets ignored.
 */
export function detectDecision(text) {
  if (!text || text.length < 20) return null;
  for (const sentence of splitSentences(text)) {
    if (sentence.length < 20 || NEGATIVE.test(sentence)) continue;
    for (const pattern of PATTERNS) {
      if (pattern.regex.test(sentence)) {
        return { excerpt: truncate(sentence, 600), pattern: pattern.name };
      }
    }
  }
  return null;
}

/** Turns a detected sentence into a short working title the user can edit. */
export function suggestTitle(excerpt) {
  const cleaned = String(excerpt || '')
    .replace(new RegExp(LABEL, 'i'), '')
    .replace(/^\s*(so|ok|okay|after discussion|update|fyi)[,:]?\s+/i, '')
    // With or without what led up to it: "After the spike we decided to ...".
    .replace(/^(?:[^.;:]{0,60}?[\s,])?(we|i|team|the team)(?:['’]ve| have| has)?\s+(decided|agreed|concluded)\s+(to|that|on)?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  // The reason belongs in the record's "why", so the title ends where the reason starts.
  const firstClause = cleaned.split(/\s[—–-]\s|;|\. |,?\s+(?:so that|so|because|since)\s/i)[0] || cleaned;
  const title = truncate(firstClause, 90).replace(/[.,;:]+$/, '');
  return title.charAt(0).toUpperCase() + title.slice(1);
}
