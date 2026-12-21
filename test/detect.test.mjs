import test from 'node:test';
import assert from 'node:assert/strict';
import { detectDecision, suggestTitle } from '../src/engine/detect.js';

test('finds the sentence that records a decision inside a longer comment', () => {
  const found = detectDecision(
    'Talked this through with security and payments. We decided to keep card data out of our systems entirely and tokenise with the provider vault. Will update the diagram tomorrow.'
  );
  assert.equal(found.pattern, 'we-decided');
  assert.equal(found.excerpt, 'We decided to keep card data out of our systems entirely and tokenise with the provider vault.');
});

test('recognises the common ways a call gets written down', () => {
  for (const text of [
    'Decision: going with at-least-once delivery, consumers must be idempotent.',
    "After the spike we're going with the managed queue instead of our own broker.",
    'Going forward, all public endpoints require an idempotency key.',
    'Legal has signed off on storing invoices for seven years.',
  ]) {
    assert.ok(detectDecision(text), text);
  }
});

test('questions and open debates are not decisions', () => {
  for (const text of [
    'Have we decided which queue to use for webhook delivery?',
    'We agreed to meet on Thursday, but the vendor is still undecided on pricing.',
    'Should we go with the managed queue or run our own broker here?',
    'Looks good to me, merging this after the tests pass.',
  ]) {
    assert.equal(detectDecision(text), null, text);
  }
});

test('the suggested title drops the lead-in and keeps the substance', () => {
  assert.equal(suggestTitle('We decided to keep card data out of our systems entirely; tokens only.'), 'Keep card data out of our systems entirely');
  assert.equal(suggestTitle('Decision: going with at-least-once delivery.'), 'Going with at-least-once delivery');
});

test('a suggested title drops what led up to the decision', () => {
  assert.equal(suggestTitle('After the spike we decided to use the managed queue for webhook delivery.'), 'Use the managed queue for webhook delivery');
});

test('a suggested title stops before the reason', () => {
  assert.equal(
    suggestTitle('We decided to keep card data out of our systems entirely and tokenise with the payment provider vault, so card numbers never reach our servers and the yearly audit stays small.'),
    'Keep card data out of our systems entirely and tokenise with the payment provider vault'
  );
  assert.equal(suggestTitle('Going with one queue because two were never in step.'), 'Going with one queue');
});

test('a decision word in the middle of an ordinary sentence is not a decision', () => {
  for (const text of [
    'This change improves decision-making for the whole support team.',
    'Expected outcome: the page loads in under two seconds.',
    'Icons must be resolution-independent on every display.',
  ]) {
    assert.equal(detectDecision(text), null, text);
  }
});

test('a line that opens with the decision word and a separator is a decision', () => {
  for (const text of [
    'Decision: we will keep one relational database.',
    'Outcome - we go with option B',
    'Notes from the sync.\n- Verdict – ship the smaller change first.',
  ]) {
    assert.equal(detectDecision(text)?.pattern, 'explicit', text);
  }
  assert.equal(suggestTitle('Outcome - we go with option B'), 'We go with option B');
});
