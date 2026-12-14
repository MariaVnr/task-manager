const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createDb } = require('../../src/shared/db');
const { requireTestDatabaseUrl } = require('../helpers/test-db');

const INDEX_NAME = 'tasks_user_status_deadline_idx';

function migrationNames(dir) {
  return fs
    .readdirSync(path.join(__dirname, '../../migrations', dir))
    .filter((file) => /\.(sql|js)$/.test(file))
    .map((file) => file.replace(/\.(sql|js)$/, ''))
    .sort();
}

test('міграції трьох типів ведуть облік в окремих таблицях', async (t) => {
  const db = createDb({ connectionString: requireTestDatabaseUrl() });
  t.after(() => db.close());

  const schema = await db.query('SELECT name FROM pgmigrations ORDER BY name');
  const indexes = await db.query('SELECT name FROM pgmigrations_indexes ORDER BY name');
  const data = await db.query("SELECT to_regclass('pgmigrations_data') AS name");

  assert.deepEqual(schema.rows.map((row) => row.name).sort(), migrationNames('schema'));
  assert.deepEqual(indexes.rows.map((row) => row.name).sort(), migrationNames('indexes'));
  assert.equal(data.rows[0].name, 'pgmigrations_data');
});

test('індекс, створений через CONCURRENTLY, існує і є валідним', async (t) => {
  const db = createDb({ connectionString: requireTestDatabaseUrl() });
  t.after(() => db.close());

  const { rows } = await db.query(
    `SELECT i.indisvalid, pg_get_indexdef(i.indexrelid) AS definition
       FROM pg_index i
       JOIN pg_class c ON c.oid = i.indexrelid
      WHERE c.relname = $1`,
    [INDEX_NAME],
  );

  assert.equal(rows.length, 1);
  assert.equal(rows[0].indisvalid, true);
  assert.match(rows[0].definition, /\(user_id, status, deadline\)/);
});
