import test from 'node:test';
import assert from 'node:assert/strict';
import { assessProposal } from '../src/engine/proposal.js';

const decision = (id, title, statement, watchTerms, anchorLabel = 'Everyone') => ({
  id,
  key: `PRC-${id}`,
  title,
  statement,
  rationale: '',
  tags: [],
  watchTerms,
  anchors: [{ kind: anchorLabel === 'Everyone' ? 'global' : 'issue', label: anchorLabel }],
});

const DECISIONS = [
  decision(1, 'One relational database is the system of record for every service', 'Every service keeps its primary data in the shared relational database. Other stores may be used as caches or search indexes, never as a system of record.', ['nosql', 'document store', 'key-value store']),
  decision(3, 'Checkout v2 is a single page, with no step-by-step wizard', 'Checkout v2 fits on one page. We do not split it into steps, tabs or a wizard.', ['wizard', 'multi-step', 'stepper'], 'PAY-1'),
  decision(5, 'Guest checkout is always available', 'Customers can always complete a purchase without creating an account.', ['require an account', 'force login'], 'PAY-1'),
  decision(7, 'Public APIs are REST; internal service calls may use binary RPC', 'Public and partner APIs stay REST with JSON. Calls between our own services may use a binary RPC protocol where latency matters.', ['soap', 'xml-rpc']),
];

const keys = (results) => results.map((r) => r.decision.key);

test('a plan that mentions a watch term is a likely conflict with that decision only', () => {
  const results = assessProposal('Move checkout session state into a NoSQL document store so reads stop competing with order writes.', DECISIONS);
  assert.deepEqual(keys(results), ['PRC-1']);
  assert.deepEqual(results[0].watchTermsFound, ['nosql', 'document store']);
});

test('sharing one common word with a decision does not make it related', () => {
  assert.deepEqual(keys(assessProposal('Rename the checkout button to say Pay now.', DECISIONS)), []);
});

test('a plan about the same subject, with no watch term, comes back as related', () => {
  const results = assessProposal('Let partners call our public APIs with JSON over REST from their own services.', DECISIONS);
  assert.deepEqual(keys(results), ['PRC-7']);
  assert.deepEqual(results[0].watchTermsFound, []);
});

test('likely conflicts are listed before related decisions', () => {
  const results = assessProposal('Add a SOAP endpoint next to the public REST APIs so partner services can call us with JSON or XML.', DECISIONS);
  assert.equal(results[0].decision.key, 'PRC-7');
  assert.ok(results[0].watchTermsFound.includes('soap'));
});
