import test from 'node:test';
import assert from 'node:assert/strict';
import { decisionsInNotes } from '../src/engine/notes.js';

test('finds every decision in meeting notes, with its reason and without who said it', () => {
  const found = decisionsInNotes(`Payments sync, 12 March
- Ana: numbers look good, two carts were stuck
- [10:32] Ben Ortiz: we decided to keep card data out of our systems entirely because audits cost us a month
- Should we go with the managed queue for refunds?
- Ana: We're going with one refund job per day. That way finance sees a single batch.
- Decision: every public endpoint runs as a separate service.`);
  assert.deepEqual(
    found.map(({ title, rationale }) => [title, rationale]),
    [
      ['Keep card data out of our systems entirely', 'Audits cost us a month'],
      ['One refund job per day', 'That way finance sees a single batch.'],
      ['Every public endpoint runs as a separate service', ''],
    ]
  );
});

test('reads a decision record section by section', () => {
  const [record, ...rest] = decisionsInNotes(`# 7. Use one relational database

Date: 2026-02-03

## Status

Accepted

## Context

Two teams run three databases and nobody can restore all of them.

## Considered Options

* One relational database
* A document store: no joins for reporting
* A key-value store - only fits the session data

## Decision

We will keep **one relational database** as the system of record.

## Consequences

Caches are allowed.
`);
  assert.equal(rest.length, 0);
  assert.deepEqual(record, {
    title: 'Use one relational database',
    statement: 'We will keep one relational database as the system of record.',
    rationale: 'Two teams run three databases and nobody can restore all of them.',
    consequences: 'Caches are allowed.',
    alternatives: [
      { option: 'A document store', reason: 'no joins for reporting' },
      { option: 'A key-value store', reason: 'only fits the session data' },
    ],
    status: 'accepted',
  });
});

test('a page copied without its markup reads the same', () => {
  const [record] = decisionsInNotes(`ADR-12: Ship checkout as a single page
Status
Proposed
Context
Every extra step loses buyers.
Decision
Checkout stays on one page.`);
  assert.equal(record.title, 'Ship checkout as a single page');
  assert.equal(record.statement, 'Checkout stays on one page.');
  assert.equal(record.rationale, 'Every extra step loses buyers.');
  assert.equal(record.status, 'proposed');
});

test('several files at once give several records, and those no longer in force are left out', () => {
  const file = (n, title, status, decision) => `# ${n}. ${title}\n\n## Status\n\n${status}\n\n## Decision\n\n${decision}\n`;
  const found = decisionsInNotes(
    [file(1, 'Use REST', 'Superseded by 3', 'We use REST.'), file(2, 'Host in the EU', 'Accepted', 'All data stays in the EU.'), file(3, 'Use gRPC inside', 'Accepted', 'Services talk gRPC.')].join('\n')
  );
  assert.deepEqual(found.map((d) => d.title), ['Host in the EU', 'Use gRPC inside']);
});

test('ordinary notes give nothing', () => {
  assert.deepEqual(decisionsInNotes('Ana is out on Friday.\nThe outcome was fine, let us look again next week.'), []);
  assert.deepEqual(decisionsInNotes(''), []);
});

test('a record that says its status in one line is read the same as one with a status section', () => {
  const file = (title, status) => `# ${title}\n\n* ${status}\n* Deciders: Ana\n\n## Context and Problem Statement\n\nWe need one.\n\n## Decision Outcome\n\n${title} for every service.\n`;
  const found = decisionsInNotes([file('Use REST', 'Status: superseded by ADR-0012'), file('Use gRPC', 'Status: proposed'), file('Use Postgres', 'Status: accepted')].join('\n'));
  assert.deepEqual(found.map((d) => [d.title, d.status]), [['Use gRPC', 'proposed'], ['Use Postgres', 'accepted']]);
});
