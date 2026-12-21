import test from 'node:test';
import assert from 'node:assert/strict';
import { findDecisions } from '../src/engine/search.js';

const decision = (id, title, statement, rationale = '') => ({ id, key: `PRC-${id}`, title, statement, rationale, tags: [], watchTerms: [], anchors: [] });

const decisions = [
  decision(1, 'One relational database', 'New services keep their data in the shared relational database.'),
  decision(2, 'データベースは一つにする', '新しいサービスは共有のリレーショナルデータベースを使う。'),
  decision(3, 'Одна база данных', 'Новые сервисы хранят данные в общей реляционной базе.', 'Меньше расходов на сопровождение.'),
];

test('search ranks by shared words', () => {
  assert.deepEqual(findDecisions(decisions, 'relational database', 5).map((d) => d.id), [1]);
  assert.deepEqual(findDecisions(decisions, 'база данных', 5).map((d) => d.id), [3]);
});

test('text written without spaces is found by what it contains', () => {
  assert.deepEqual(findDecisions(decisions, 'リレーショナルデータベース', 5).map((d) => d.id), [2]);
  assert.deepEqual(findDecisions(decisions, 'ОПРОВОЖДЕНИ', 5).map((d) => d.id), [3]);
});

test('a search that matches nothing returns nothing', () => {
  assert.deepEqual(findDecisions(decisions, 'spreadsheet', 5), []);
});
