import test from 'node:test';
import assert from 'node:assert/strict';
import { parseScopeToken } from '../src/engine/scope.js';

test('a keyword followed by a separator names the kind of scope', () => {
  assert.deepEqual(parseScopeToken('project PAY'), { kind: 'project', body: 'PAY' });
  assert.deepEqual(parseScopeToken('label:payments'), { kind: 'label', body: 'payments' });
  assert.deepEqual(parseScopeToken('Component = Checkout API'), { kind: 'component', body: 'Checkout API' });
  assert.deepEqual(parseScopeToken('epic PAY-7'), { kind: 'epic', body: 'PAY-7' });
});

test('a key that merely starts with a keyword is left whole', () => {
  assert.deepEqual(parseScopeToken('SPACE-12'), { kind: null, body: 'SPACE-12' });
  assert.deepEqual(parseScopeToken('EPIC-7'), { kind: null, body: 'EPIC-7' });
  assert.deepEqual(parseScopeToken('labels'), { kind: null, body: 'labels' });
  assert.deepEqual(parseScopeToken('PAY-12'), { kind: null, body: 'PAY-12' });
});

test('words for the whole organisation mean everyone', () => {
  assert.deepEqual(parseScopeToken(' Everyone '), { kind: 'global', body: '' });
});
