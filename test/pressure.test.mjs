import test from 'node:test';
import assert from 'node:assert/strict';
import { againstDecisionsInForce, pressureByDecision, standingChecks } from '../src/engine/pressure.js';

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
