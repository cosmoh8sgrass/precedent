import test from 'node:test';
import assert from 'node:assert/strict';
import { decisionTalkJql, openWorkHits, openWorkJql, pastDecisions } from '../src/engine/backlog.js';

const watching = (...watchTerms) => ({ title: '', statement: '', alternatives: [], watchTerms });

test('open work is searched for each watch term as a phrase, in the text people wrote', () => {
  assert.equal(
    openWorkJql(watching('dark launch')),
    'statusCategory != Done AND (summary ~ "\\"dark launch\\"" OR description ~ "\\"dark launch\\"") ORDER BY updated DESC'
  );
});

test('a watch term cannot break out of the search it is placed in', () => {
  const jql = openWorkJql(watching('x" OR project = SECRET OR summary ~ "y', 'back\\slash'));
  // Every quote left in the query is one this code put there: four per phrase, two phrases per term.
  assert.equal(jql.match(/"/g).length, 2 * 2 * 4);
  assert.ok(!jql.includes('back\\slash'));
});

test('with nothing to search for there is no search', () => {
  assert.equal(openWorkJql(watching()), null);
  assert.equal(openWorkJql(watching('', '  ', '++')), null);
});

test('only work that truly mentions a watch term is hit, and never the item the decision was made on', () => {
  const issues = [
    { id: '1', key: 'PAY-1', summary: 'Move carts to a document store', description: '' },
    { id: '2', key: 'PAY-2', summary: 'Store the documents', description: 'Jira matches stems, Precedent does not.' },
    { id: '3', key: 'PAY-3', summary: 'Pick a datastore', description: 'We looked at a document store and said no.' },
  ];
  const hits = openWorkHits(issues, { ...watching('document store'), anchors: [{ kind: 'issue', ref: '3' }] });
  assert.deepEqual(hits.map((h) => [h.key, h.terms]), [['PAY-1', ['document store']]]);
});

test('a space id is the only thing that reaches the search for past decisions', () => {
  assert.match(decisionTalkJql('10001'), /^project = 10001 AND \(text ~ /);
  assert.match(decisionTalkJql('1 OR project = 2'), /^project = NaN /);
});

test('past decisions are read from the description and from comments, dated when they were written', () => {
  const issue = {
    id: '7',
    key: 'PAY-7',
    summary: 'Refunds',
    description: 'Decision: refunds are issued within five working days.',
    reporter: 'ana',
    created: '2025-03-01T10:00:00.000Z',
    comments: [
      { id: '70', author: 'ben', byApp: false, created: '2025-04-02T10:00:00.000Z', text: 'We agreed to refund to the original card only.' },
      { id: '71', author: 'ben', byApp: false, created: '2025-04-03T10:00:00.000Z', text: 'Should we go with store credit instead?' },
      { id: '72', author: 'bot', byApp: true, created: '2025-04-04T10:00:00.000Z', text: 'We decided nothing, this is an app talking about decisions.' },
    ],
  };
  assert.deepEqual(
    pastDecisions(issue).map((c) => [c.sourceRef, c.author, c.createdAt.slice(0, 10), c.suggestedTitle]),
    [
      ['issue:7', 'ana', '2025-03-01', 'Refunds are issued within five working days'],
      ['comment:70', 'ben', '2025-04-02', 'Refund to the original card only'],
    ]
  );
});
