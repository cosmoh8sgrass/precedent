import test from 'node:test';
import assert from 'node:assert/strict';
import { updateMatters } from '../src/engine/events.js';

const now = Date.parse('2026-03-02T10:00:20.000Z');
const justCreated = '2026-03-02T10:00:10.000Z';
const older = '2026-03-02T09:00:00.000Z';

test('an edit to what gets checked is checked, even seconds after the work item was created', () => {
  assert.equal(updateMatters([{ field: 'description' }], justCreated, now), true);
  assert.equal(updateMatters([{ field: 'status' }, { field: 'labels' }], justCreated, now), true);
});

test('an edit to something else is not checked', () => {
  assert.equal(updateMatters([{ field: 'priority' }, { field: 'assignee' }], older, now), false);
});

test('a status move is checked, because finished work needs no review', () => {
  assert.equal(updateMatters([{ field: 'status' }], older, now), true);
});

test('the empty update that trails every new work item is not checked', () => {
  assert.equal(updateMatters([], justCreated, now), false);
  assert.equal(updateMatters(undefined, justCreated, now), false);
});

test('an update that does not say what changed is checked once the work item is no longer new', () => {
  assert.equal(updateMatters([], older, now), true);
});
