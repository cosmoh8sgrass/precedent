import test from 'node:test';
import assert from 'node:assert/strict';
import { alsoWatched, describeTerms, readText, signalOf, stillWatches } from '../src/engine/watch.js';
import { relatedDecisions } from '../src/engine/related.js';
import { tryTerms } from '../src/engine/terms.js';

const decision = (rest) => ({ id: 1, key: 'PRC-1', title: '', statement: '', rationale: '', watchTerms: [], alternatives: [], tags: [], anchors: [], ...rest });
const runsInto = (d, title, body = '') => signalOf(d, readText(title, body));

const postgres = decision({
  title: 'PostgreSQL is the only primary datastore',
  statement: 'All state lives in PostgreSQL. No service may keep its primary data in a key-value store.',
  watchTerms: ['mongodb'],
  alternatives: [{ option: 'Neo4j', reason: '' }],
});

test('naming another product of a kind that was ruled out is noticed, and explained', () => {
  const { terms } = runsInto(postgres, 'Move merchant profiles to Couchbase');
  assert.deepEqual(terms, ['Couchbase']);
  assert.deepEqual(describeTerms(postgres, terms), ['"Couchbase" (a document database like mongodb)']);
});

test('what a decision rejected or forbids counts, even when nobody typed it as a watch term', () => {
  assert.deepEqual(runsInto(postgres, 'Store the referral tree in Neo4j').terms, ['Neo4j']);
  assert.deepEqual(runsInto(postgres, 'Keep carts in DynamoDB').terms, ['DynamoDB']);
});

test('what a decision chose never counts against it', () => {
  const chosen = decision({ title: 'BigQuery is our single warehouse', watchTerms: ['snowflake'] });
  assert.deepEqual(runsInto(chosen, 'Load orders into BigQuery every hour').terms, []);
  assert.deepEqual(runsInto(chosen, 'Load orders into ClickHouse every hour').terms, ['ClickHouse']);
  assert.ok(!alsoWatched(chosen)[0].names.includes('bigquery'));
  assert.deepEqual(runsInto(postgres, 'Tune Postgres autovacuum').terms, []);
});

test('work that moves away from something is not flagged for naming it', () => {
  const noSdk = decision({ title: 'We run our own analytics', watchTerms: ['facebook sdk'] });
  assert.deepEqual(runsInto(noSdk, 'Remove what is left of the Facebook SDK'), { terms: [], leaving: ['facebook sdk'] });
  assert.deepEqual(runsInto(noSdk, 'Add the Facebook SDK to the app').terms, ['facebook sdk']);
  assert.deepEqual(runsInto(noSdk, 'Drop the Facebook SDK into the app').terms, ['facebook sdk']);
  assert.deepEqual(runsInto(noSdk, 'Replace our own events with the Facebook SDK').terms, ['facebook sdk']);
});

test('moving to what was decided is following the decision, moving away from it is not', () => {
  const airflow = decision({ title: 'Scheduled jobs run in Airflow', watchTerms: ['cron'] });
  assert.deepEqual(runsInto(airflow, 'Move the last cron jobs into Airflow').terms, []);
  assert.deepEqual(runsInto(airflow, 'Move the nightly import from Airflow to cron').terms, ['cron']);
});

test('removing something the decision asks for is still flagged', () => {
  const guests = decision({ title: 'Guest checkout is always there', statement: 'Shoppers pay with guest checkout.', watchTerms: ['guest checkout'] });
  assert.deepEqual(runsInto(guests, 'Remove guest checkout from the basket').terms, ['guest checkout']);
});

test('a watched phrase is found with a word in between and in another form', () => {
  const rule = decision({ watchTerms: ['skip sign-off', 'delete appointment'] });
  assert.deepEqual(runsInto(rule, 'Skipping the final sign-off for copy changes').terms, ['skip sign-off']);
  assert.deepEqual(runsInto(rule, 'Deletes old appointments at night').terms, ['delete appointment']);
  assert.deepEqual(runsInto(rule, 'Delete the user. Each appointment stays.').terms, []);
});

test('a flag stands for as long as the decision would raise it', () => {
  assert.ok(stillWatches(postgres, 'Couchbase'));
  assert.ok(!stillWatches(decision({ watchTerms: ['wizard'] }), 'Couchbase'));
});

test('a new decision is compared with the ones it may contradict or repeat', () => {
  const others = [postgres, decision({ id: 2, key: 'PRC-2', title: 'Release notes are written by support', statement: 'Support writes them every Friday.' })];
  const kinds = (draft) => relatedDecisions(decision({ id: null, ...draft }), others).map((r) => [r.kind, r.decision.id]);
  assert.deepEqual(kinds({ title: 'The catalogue moves to Couchbase', statement: 'From March it is stored there.' }), [['contradicts', 1]]);
  assert.deepEqual(kinds({ title: 'No document store', statement: 'We do not use MongoDB.' }), []);
  assert.deepEqual(kinds({ title: 'Office plants are watered on Monday', statement: 'By whoever is first.' }), []);
});

test('a reason names the closest watch term', () => {
  const decision = { title: 'One relational database', statement: 'One relational database holds everything.', watchTerms: ['nosql', 'document store'], alternatives: [] };
  assert.deepEqual(describeTerms(decision, ['MongoDB', 'document database']), ['"MongoDB" (counts as document store)', '"document database" (counts as document store)']);
});

test('a new watch term is refused when it would raise more noise than it is worth', () => {
  const rule = decision({ title: 'Checkout is a single page', statement: 'Checkout is a single page.', watchTerms: ['wizard'] });
  const work = (count, summary) => Array.from({ length: count }, (_, i) => ({ key: `PAY-${i}`, summary, description: '' }));
  const verdict = (term, work_) => tryTerms(rule, [term], work_)[0].refused;
  assert.equal(verdict('second screen', { open: work(3, 'Add a second screen for gifts') }), null);
  assert.match(verdict('delivery', { open: work(11, 'Show the delivery date') }), /11 open work items/);
  assert.match(verdict('Wizard', {}), /already/);
  assert.match(verdict('checkout page', {}), /asks for/);
  // Work that is flagged today gains nothing and loses nothing from one more word.
  assert.equal(verdict('gift', { open: work(11, 'Add a gift wizard') }), null);
});

test('a word that only starts like "ban" does not count as keeping something out', () => {
  assert.deepEqual(runsInto(decision({ watchTerms: ['document store'] }), 'Store bank statements in a document store').terms, ['document store']);
  assert.deepEqual(runsInto(decision({ watchTerms: ['without a flag'] }), 'Release the banner without a flag').terms, ['without a flag']);
  assert.deepEqual(runsInto(decision({ watchTerms: ['mongodb'] }), 'Ban MongoDB in new services').terms, []);
});

test('dropping one thing and adopting another is not leaving the second one', () => {
  for (const title of ['Drop Postgres and adopt MongoDB', 'Remove the session table and introduce MongoDB', 'Retire the relational database and store orders in MongoDB']) {
    assert.deepEqual(runsInto(decision({ watchTerms: ['mongodb'] }), title).terms, ['mongodb'], title);
  }
  assert.deepEqual(runsInto(decision({ watchTerms: ['mongodb'] }), 'Drop MongoDB and adopt Postgres').terms, []);
});

test('naming what was turned down first does not rule out what was chosen', () => {
  const chosen = decision({ title: 'We no longer use MongoDB, new services use PostgreSQL', watchTerms: [] });
  assert.deepEqual(runsInto(chosen, 'Index the orders table in PostgreSQL').terms, []);
  assert.deepEqual(runsInto(chosen, 'Keep carts in MongoDB').terms, ['MongoDB']);
  const list = decision({ title: 'No service may add a cache, or use MongoDB' });
  assert.deepEqual(runsInto(list, 'Keep carts in MongoDB').terms, ['MongoDB']);
});

test('everyday words are not mistaken for product names', () => {
  const eu = decision({ watchTerms: ['us region'] });
  assert.deepEqual(runsInto(eu, 'Let us account for refunds in the report').terms, []);
  const money = decision({ watchTerms: ['float'] });
  assert.deepEqual(runsInto(money, 'Double-check the invoice total').terms, []);
});
