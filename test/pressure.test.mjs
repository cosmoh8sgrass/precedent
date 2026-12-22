import test from 'node:test';
import assert from 'node:assert/strict';
import { againstDecisionsInForce, pressureByDecision, standingChecks, statusFrom } from '../src/engine/pressure.js';
import { watchRecord } from '../src/engine/terms.js';

const decisions = [
  { id: 1, status: 'accepted' },
  { id: 2, status: 'superseded' },
  { id: 3, status: 'retired' },
  { id: 4, status: 'proposed' },
];
// Newest first, the order the database returns them in.
const checks = [
  { decisionId: 1, issueId: '10', verdict: 'complies' },
  { decisionId: 1, issueId: '11', verdict: 'flagged' },
  { decisionId: 2, issueId: '10', verdict: 'flagged' },
  { decisionId: 3, issueId: '12', verdict: 'conflicts' },
  { decisionId: 4, issueId: '12', verdict: 'conflicts' },
  { decisionId: 1, issueId: '10', verdict: 'flagged' },
];

test('only the newest check for a work item and decision counts', () => {
  const standing = standingChecks(checks);
  assert.equal(standing.length, 5);
  assert.equal(standing.find((c) => c.decisionId === 1 && c.issueId === '10').verdict, 'complies');
});

test('checks against superseded and retired decisions put nothing under pressure', () => {
  const pressing = againstDecisionsInForce(standingChecks(checks), decisions);
  assert.deepEqual([...new Set(pressing.map((c) => c.decisionId))].sort(), [1, 4]);
  assert.deepEqual(pressureByDecision(pressing), {
    1: { open: 1, conflicts: 0, cleared: 1 },
    4: { open: 0, conflicts: 1, cleared: 0 },
  });
});

test('a check whose decision was deleted puts nothing under pressure', () => {
  assert.deepEqual(againstDecisionsInForce([{ decisionId: 9, issueId: '10', verdict: 'flagged' }], decisions), []);
});

test('a work item takes the status of its worst standing check', () => {
  const inForce = [
    { id: 1, key: 'PRC-1', status: 'accepted' },
    { id: 2, key: 'PRC-2', status: 'accepted' },
    { id: 3, key: 'PRC-3', status: 'proposed' },
    { id: 4, key: 'PRC-4', status: 'superseded' },
  ];
  const on = (...pairs) => statusFrom(pairs.map(([decisionId, verdict]) => ({ decisionId, issueId: '10', verdict, decision: inForce.find((d) => d.id === decisionId) })));
  assert.deepEqual(on([1, 'complies'], [2, 'conflicts']), { status: 'conflict', decisions: ['PRC-1', 'PRC-2'] });
  assert.deepEqual(on([1, 'acknowledged'], [2, 'flagged']), { status: 'review', decisions: ['PRC-1', 'PRC-2'] });
  assert.deepEqual(on([1, 'complies']), { status: 'clear', decisions: ['PRC-1'] });
  assert.deepEqual(on([1, 'dismissed']), { status: 'none', decisions: [] });
  // Neither a decision that was replaced nor one nobody has agreed to yet may hold work back.
  assert.deepEqual(on([4, 'conflicts']), { status: 'none', decisions: [] });
  assert.deepEqual(on([3, 'conflicts']), { status: 'review', decisions: ['PRC-3'] });
});

test('words that only ever raised false alarms are told apart from ones that caught something', () => {
  const check = (issueId, verdict, matchedTerms = []) => ({ decisionId: 1, issueId, issueKey: `A-${issueId}`, verdict, matchedTerms });
  const checks = [
    ...[1, 2, 3].flatMap((id) => [check(id, 'complies'), check(id, 'flagged', ['drawer'])]),
    ...[4, 5, 6].flatMap((id) => [check(id, 'dismissed'), check(id, 'flagged', ['hamburger'])]),
    check(7, 'conflicts'),
    check(7, 'flagged', ['hamburger']),
    check(8, 'conflicts'),
  ];
  assert.deepEqual(watchRecord(checks), { noisy: [{ term: 'drawer', cleared: 3, conflicts: 0 }], missed: ['A-8'] });
});
