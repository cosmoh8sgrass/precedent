import test from 'node:test';
import assert from 'node:assert/strict';
import { assess } from '../src/engine/assess.js';

const decision = (id, watchTerms, extra = {}) => ({ id, key: `PRC-${id}`, title: `Decision ${id}`, statement: 'Ledger entries are append only.', tags: [], watchTerms, ...extra });
const check = (verdict, source) => ({ verdict, source });
const issue = { summary: 'Tidy the release notes', description: 'Reword two headings and fix a typo.' };

test('a rule flag is stale once the work item no longer mentions the watch term', () => {
  const result = assess({ issue, active: [decision(1, ['document store'])], viaByDecision: new Map(), checks: { 1: check('flagged', 'rule') } });
  assert.deepEqual(result.staleFlags, [1]);
  assert.deepEqual(result.items, []);
});

test('a rule flag stands while the watch term is still there', () => {
  const mentions = { summary: 'Move orders to a document store', description: '' };
  const result = assess({ issue: mentions, active: [decision(1, ['document store'])], viaByDecision: new Map(), checks: { 1: check('flagged', 'rule') } });
  assert.deepEqual(result.staleFlags, []);
  assert.equal(result.items[0].state, 'flagged');
});

test('a verdict from an agent or a person is never treated as a stale flag', () => {
  for (const verdict of ['conflicts', 'complies', 'acknowledged', 'dismissed']) {
    const result = assess({ issue, active: [decision(1, ['document store'])], viaByDecision: new Map(), checks: { 1: check(verdict, 'agent') } });
    assert.deepEqual(result.staleFlags, [], verdict);
  }
});

test('a logged verdict keeps its decision on the work item even with nothing else tying them together', () => {
  const states = { conflicts: 'conflict', complies: 'clear', acknowledged: 'acknowledged' };
  for (const [verdict, state] of Object.entries(states)) {
    const result = assess({ issue, active: [decision(1, ['document store'])], viaByDecision: new Map(), checks: { 1: check(verdict, 'mcp') } });
    assert.equal(result.items.length, 1, verdict);
    assert.equal(result.items[0].state, state);
    assert.equal(result.items[0].via[0].kind, 'checked');
    assert.equal(result.tally[state], 1);
  }
});

test('a dismissed or unchecked decision with no tie to the work item stays off it', () => {
  assert.deepEqual(assess({ issue, active: [decision(1, ['document store'])], viaByDecision: new Map(), checks: { 1: check('dismissed', 'user') } }).items, []);
  assert.deepEqual(assess({ issue, active: [decision(1, ['document store'])], viaByDecision: new Map(), checks: {} }).items, []);
});

test('an anchored decision applies, and a watch term on it raises a flag', () => {
  const via = new Map([[1, [{ kind: 'parent', label: 'PAY-1' }]]]);
  const quiet = assess({ issue, active: [decision(1, ['document store'])], viaByDecision: via, checks: {} });
  assert.equal(quiet.items[0].state, 'applies');
  const loud = assess({ issue: { summary: 'Try a document store', description: '' }, active: [decision(1, ['document store'])], viaByDecision: via, checks: {} });
  assert.equal(loud.items[0].state, 'flagged');
  assert.deepEqual(loud.items[0].signal, ['document store']);
});

test('the work item a decision was made on is not flagged by that decision', () => {
  const thread = { key: 'PAY-400', summary: 'Where do sessions live?', description: 'Options: a document store or our database.' };
  const made = decision(1, ['document store'], { sourceRef: 'PAY-400' });
  const [item] = assess({ issue: thread, active: [made], viaByDecision: new Map([[1, [{ kind: 'direct', label: 'PAY-400' }]]]), checks: {} }).items;
  assert.equal(item.state, 'applies');
  const other = assess({ issue: { ...thread, key: 'PAY-401' }, active: [made], viaByDecision: new Map(), checks: {} });
  assert.equal(other.items[0].state, 'flagged');
});
