const test = require('node:test');
const assert = require('node:assert/strict');
const { assertTestDatabase, resetTestDatabase } = require('../helpers/test-db');

function fakePool(databaseName) {
  const queries = [];
  return {
    queries,
    async query(text) {
      queries.push(text);
      return { rows: [{ name: databaseName }] };
    },
  };
}

test('assertTestDatabase: приймає базу taskmanager_test', async () => {
  await assert.doesNotReject(assertTestDatabase(fakePool('taskmanager_test')));
});

test('assertTestDatabase: відхиляє будь-яку іншу базу', async () => {
  for (const name of ['taskmanager_api', 'postgres', 'taskmanager_test2', '']) {
    await assert.rejects(assertTestDatabase(fakePool(name)), /Refusing to modify database/);
  }
});

test('resetTestDatabase: очищає таблиці в тестовій БД', async () => {
  const pool = fakePool('taskmanager_test');
  await resetTestDatabase(pool);
  assert.equal(pool.queries.length, 2);
  assert.match(pool.queries[1], /^TRUNCATE users, sessions, tasks/);
});

test('resetTestDatabase: не виконує TRUNCATE в іншій БД', async () => {
  const pool = fakePool('taskmanager_api');
  await assert.rejects(resetTestDatabase(pool), /taskmanager_api/);
  assert.equal(pool.queries.length, 1);
  assert.ok(pool.queries.every((text) => !/TRUNCATE/.test(text)));
});
