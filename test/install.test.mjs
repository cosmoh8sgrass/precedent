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
