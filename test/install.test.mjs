import assert from 'node:assert/strict';
import { test } from 'node:test';
import { context } from './support/forge.mjs';

const { resolver } = await import('../src/index.js');

test('a page opened while the install is still creating the tables gets its answer', async () => {
  // Another copy of the app (the install trigger) finishes the tables after this copy's first
  // queries have failed, and before this copy looks at the schema version.
  const { kvs, migrationRunner, store } = fakeForge;
  const read = kvs.get;
  kvs.get = async (key) => {
    if (key === 'schema:version' && !store.has(key)) {
      await read(key);
      await migrationRunner.run();
      store.set(key, 3);
    }
    return read(key);
  };
  const answer = await resolver['hub.load']({ payload: {}, context: { ...context, extension: {} } });
  assert.equal(answer.error, undefined);
  assert.deepEqual(answer.data.list.decisions, []);
});

test('one running copy that serves two sites keeps what it remembers about them apart', async () => {
  const { store } = fakeForge;
  const open = (siteUrl) => resolver['hub.load']({ payload: {}, context: { ...context, siteUrl, extension: {} } });
  await open('https://a.example');
  const { getSite, rememberSite } = await import('../src/site.js');
  await rememberSite({ siteUrl: 'https://a.example', cloudId: 'a' });

  // The next request is for another customer, with a store and a database of its own.
  const siteA = new Map(store);
  store.clear();
  fakeForge.installation = 'site-b';
  assert.equal((await getSite()).baseUrl, 'https://team.example');
  const { ensureSchema } = await import('../src/db/schema.js');
  store.set('schema:version', 0);
  const { run } = fakeForge.migrationRunner;
  let applied = false;
  fakeForge.migrationRunner.run = async () => void (applied = true);
  await ensureSchema();
  assert.equal(applied, true);

  Object.assign(fakeForge.migrationRunner, { run });
  store.clear();
  for (const [key, value] of siteA) store.set(key, value);
  fakeForge.installation = 'site-a';
  assert.equal((await getSite()).baseUrl, 'https://a.example');
});
