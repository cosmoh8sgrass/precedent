// How well does Precedent notice work that goes against a decision? Run with: npm run eval
//
// cases.json holds four made-up teams with 24 decisions and 160 work items, written without
// knowledge of how the matching works. Half of the items ("tune") were looked at while the matching
// was improved. The other half ("heldout") was only counted, so its numbers are the honest ones. One
// of its items was printed once by mistake; nothing was changed because of it.
import { readFileSync } from 'node:fs';
import { assess } from '../src/engine/assess.js';

const { teams } = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url)));
const details = process.argv.includes('--details');

const outcomes = [];
for (const team of teams) {
  const active = team.decisions.map((d, index) => ({ tags: [], status: 'accepted', consequences: '', ...d, id: index + 1, name: d.id, key: d.id, anchors: [{ kind: 'global', ref: '*', label: 'Everyone' }] }));
  const viaByDecision = new Map(active.map((d) => [d.id, [{ kind: 'global', label: 'Everyone' }]]));
  for (const item of team.items) {
    const { items } = assess({ issue: item, active, viaByDecision, checks: {} });
    const flagged = items.filter((i) => i.state === 'flagged').map((i) => i.decision.name);
    outcomes.push({ ...item, flagged, caught: item.against ? flagged.includes(item.against) : null });
  }
}

const percent = (part, whole) => `${part}/${whole} (${Math.round((part / whole) * 100)}%)`;

for (const half of ['tune', 'heldout']) {
  const mine = outcomes.filter((o) => o.half === half);
  const conflicts = mine.filter((o) => o.kind === 'conflict');
  const rest = mine.filter((o) => o.kind !== 'conflict');
  console.log(`\n${half}`);
  console.log(`  conflicts flagged       ${percent(conflicts.filter((o) => o.caught).length, conflicts.length)}`);
  for (const kind of ['near-miss', 'unrelated']) {
    const same = rest.filter((o) => o.kind === kind);
    console.log(`  ${`${kind} flagged`.padEnd(24)}${percent(same.filter((o) => o.flagged.length).length, same.length)}`);
  }
  if (details && half === 'tune') {
    for (const o of mine) {
      const wrong = o.kind === 'conflict' ? !o.caught : o.flagged.length;
      if (wrong) console.log(`    ${o.kind === 'conflict' ? 'missed ' : 'false  '} ${o.id} ${o.against || ''} [${o.flagged.join(',')}] ${o.summary}`);
    }
  }
}
