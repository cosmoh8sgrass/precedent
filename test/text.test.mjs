import test from 'node:test';
import assert from 'node:assert/strict';
import { adfToText, findTerm, rank, tokenize } from '../src/util/text.js';

const findWatchTerms = (text, terms) => terms.filter((term) => findTerm(text, term).length);

test('watch terms match whole words and phrases, in any case', () => {
  const text = 'Break checkout into a Multi-Step wizard and stream events to the us-east warehouse.';
  assert.deepEqual(findWatchTerms(text, ['wizard', 'multi-step', 'us-east', 'stepper']), ['wizard', 'multi-step', 'us-east']);
});

test('a watch term does not match inside a longer word', () => {
  assert.deepEqual(findWatchTerms('We must keep going with the documentation plan', ['us', 'go', 'document']), []);
});

test('watch terms that end in punctuation still match', () => {
  assert.deepEqual(findWatchTerms('Rewrite the parser in C++, then port it to node.js.', ['c++', 'node.js']), ['c++', 'node.js']);
});

test('ranking puts the decision that shares rare words first and drops unrelated ones', () => {
  const docs = [
    { id: 'relational', text: 'One relational database is the only primary datastore for new services' },
    { id: 'flags', text: 'Every customer-facing change ships behind a feature flag' },
    { id: 'eu', text: 'Personal data of EU customers stays in EU regions' },
  ];
  const ranked = rank('Pick a primary datastore for the billing service', docs);
  assert.equal(ranked[0].id, 'relational');
  assert.ok(ranked[0].terms.includes('datastore'));
  assert.ok(!ranked.some((r) => r.id === 'eu'));
});

test('different forms of a word are treated as the same word', () => {
  assert.deepEqual(tokenize('services caches stored databases'), tokenize('service cache storing database'));
});

test('filler words carry no weight', () => {
  assert.equal(tokenize('The service is using a new database').length, 2);
});

test('a native decision block is labelled when flattened to text', () => {
  const adf = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Notes from the review.' }] },
      { type: 'decisionList', content: [{ type: 'decisionItem', attrs: { state: 'DECIDED' }, content: [{ type: 'text', text: 'Use the managed queue.' }] }] },
    ],
  };
  assert.equal(adfToText(adf), 'Notes from the review.\nDecision: Use the managed queue.');
});

test('words outside the Latin alphabet survive tokenising', () => {
  assert.deepEqual(tokenize('Größe'), tokenize('größe'));
  assert.ok(tokenize('Größe')[0].includes('ö'));
  assert.equal(tokenize('Одна реляционная база данных').length, 4);
  assert.equal(tokenize('データベース は 一つ').length, 2);
  assert.deepEqual(tokenize('हिंदी भाषा'), ['हिंदी', 'भाषा']);
});

test('ranking works for text outside the Latin alphabet', () => {
  const docs = [
    { id: 'size', text: 'Die Größe des Pakets bleibt unter einem Megabyte' },
    { id: 'greeting', text: 'Viele Grüße an alle im Team' },
    { id: 'database', text: 'Одна реляционная база данных для новых сервисов' },
  ];
  assert.deepEqual(rank('Größe', docs).map((r) => r.id), ['size']);
  assert.deepEqual(rank('база данных', docs).map((r) => r.id), ['database']);
});

test('a watch term also matches its plural', () => {
  assert.deepEqual(findWatchTerms('Evaluate document stores for the catalogue', ['document store']), ['document store']);
  assert.deepEqual(findWatchTerms('Two wizards and three message buses', ['wizard', 'message bus']), ['wizard', 'message bus']);
});

test('plural matching does not turn a term into a different word', () => {
  assert.deepEqual(findWatchTerms('The analytic view uses wizardry and goes far', ['analytics', 'us', 'wizard', 'go']), []);
});

test('a phrase written in the plural is found in the singular too', () => {
  const found = (text, term) => findTerm(text, term).map((m) => m.written);
  assert.deepEqual(found('Move gift options to a separate tab', 'separate tabs'), ['separate tab']);
  assert.deepEqual(found('One registration field more', 'registration fields'), ['registration field']);
  assert.deepEqual(found('Skip the final proces', 'skip process'), []);
});
