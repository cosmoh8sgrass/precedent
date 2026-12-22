import { splitSentences, truncate } from '../util/text.js';
import { detectDecisions, suggestTitle } from './detect.js';

// Sections of a written decision record, under the names the common templates give them.
const SECTIONS = {
  status: /^status$/i,
  context: /^(context|background|problem|problem statement|context and problem statement)$/i,
  drivers: /^(why|rationale|reasons?|reasoning|decision drivers|justification)$/i,
  statement: /^(decision|decision outcome|outcome|resolution|what we decided)$/i,
  alternatives: /^(alternatives|alternatives considered|considered options|options considered|options|rejected alternatives)$/i,
  consequences: /^(consequences|positive consequences|negative consequences|implications|impact)$/i,
};

// Whether a record that says this still binds anyone.
const NO_LONGER = /^\W*(superseded|deprecated|rejected|obsolete|retired)\b/i;
const NOT_YET = /^\W*(proposed|draft|in review|under review|rfc)\b/i;

const MARKS = /^[\s>#*_-]+|[\s*_#:]+$/g;
const bare = (line) => line.replace(MARKS, '').trim();
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const isHeading = (line) => /^\s*#{1,6}\s/.test(line);
const sectionOf = (line) => Object.keys(SECTIONS).find((name) => SECTIONS[name].test(bare(line))) || null;

// "ADR-0007: ", "7. ", "[DECISION] " and the like in front of a title.
const NUMBERED = /^(?:\[?(?:adr|decision|rfc)\]?[\s#:-]*)?(?:\d{1,5}\s*[.:)–—-]\s*)?/i;

const plain = (text) =>
  text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*`]|__/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

function alternativesIn(text) {
  return text
    .split('\n')
    .filter((line) => /^\s*(?:[-*•]|\d+[.)])\s+\S/.test(line))
    .map((line) => {
      const [option, ...reason] = plain(line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')).split(/:\s+|\s[–—-]\s/);
      return { option: option.trim(), reason: reason.join(' - ').trim() };
    });
}

/** Cuts a text into the written records in it: a title, followed by sections with known names. */
function recordsIn(text) {
  const records = [];
  let title = '';
  let record = null;
  let section = null;
  let said = '';
  for (const line of text.split('\n')) {
    if (!bare(line)) {
      if (section) record[section] += '\n';
      continue;
    }
    // Many templates give the status in one line above the first section.
    const status = section ? null : line.match(/^\W*status\s*:\s*(\S.*)$/i);
    if (status) {
      said = status[1];
      continue;
    }
    const name = sectionOf(line);
    if (name) {
      // The same section twice means the next record has started without a heading we know.
      if (!record || (record[name] !== undefined && (name === 'status' || name === 'statement'))) {
        record = { title, said };
        said = '';
        records.push(record);
        title = '';
      }
      record[name] = record[name] === undefined ? '' : `${record[name]}\n`;
      section = name;
    } else if (/^\s*#\s/.test(line) || (!record && !title)) {
      title = bare(line);
      record = null;
      section = null;
    } else if (isHeading(line)) {
      section = null;
    } else if (section) {
      record[section] += `${line}\n`;
    }
  }
  return records.filter((r) => r.statement?.trim());
}

function fromRecord(record) {
  const status = record.status || record.said;
  if (NO_LONGER.test(status)) return null;
  const statement = plain(record.statement);
  const title = bare(record.title || '').replace(NUMBERED, '');
  const alternatives = alternativesIn(record.alternatives || '');
  // Many templates list the option that won along with the rest.
  const chosen = `${title} ${statement.split('\n')[0]}`.toLowerCase();
  return {
    title: truncate(title || suggestTitle(splitSentences(statement)[0]), 255),
    statement,
    rationale: plain(record.drivers || record.context || ''),
    consequences: plain(record.consequences || ''),
    alternatives: alternatives.filter((a) => a.reason || !chosen.includes(a.option.toLowerCase())),
    status: NOT_YET.test(status) ? 'proposed' : 'accepted',
  };
}

// "[10:32] Ana: ", "- ", "* Ana (she/her) 10:32 AM: " in front of what someone said.
const SPEAKER = /^\W*(?:\[?\d{1,2}[:.]\d{2}(?:\s?[ap]m)?\]?\s*)?(?!Decision|Decided|Resolution|Outcome|Final call|Verdict)(?:[\p{Lu}][\p{L}.'’-]*(?:\s[\p{Lu}][\p{L}.'’-]*){0,2}(?:\s\([^)]*\))?(?:\s\d{1,2}[:.]\d{2}(?:\s?[AP]M)?)?:\s+)?/u;
const BECAUSE = /(?:,?\s+(?:because|since)|,\s+as)\s+(.{12,})$/i;
const REASON_FOLLOWS = /^\W*(because|the reason|reason|why|that way|this way|otherwise|this avoids|this keeps|it (?:avoids|keeps|saves))\b/i;

function fromSentences(text) {
  const sentences = splitSentences(text).map((sentence) => sentence.replace(SPEAKER, ''));
  return sentences.flatMap((sentence, index) => {
    if (!detectDecisions(sentence).length) return [];
    const next = sentences[index + 1] || '';
    const because = sentence.match(BECAUSE)?.[1];
    const reason = because || (REASON_FOLLOWS.test(next) ? next : '');
    return [{ title: suggestTitle(sentence), statement: capital(plain(sentence)), rationale: capital(plain(reason)), consequences: '', alternatives: [], status: 'accepted' }];
  });
}

/**
 * Decisions in text that comes from outside Jira: meeting notes, a page, a chat, or decision
 * records kept as files. Records are read section by section; anything else sentence by sentence.
 * Returns drafts for a person to check: [{ title, statement, rationale, consequences, alternatives, status }].
 */
export function decisionsInNotes(text) {
  const clean = String(text || '').replace(/\r\n?/g, '\n');
  const records = recordsIn(clean);
  const drafts = records.length ? records.map(fromRecord).filter(Boolean) : fromSentences(clean);
  return drafts.filter((draft, index) => drafts.findIndex((d) => d.statement === draft.statement) === index);
}
