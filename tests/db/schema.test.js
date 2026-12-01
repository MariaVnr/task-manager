const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createDb } = require('../../src/shared/db');
const { createLogger } = require('../../src/shared/logger');

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const withDb = TEST_DATABASE_URL ? test : test.skip;

const db = TEST_DATABASE_URL
  ? createDb({ connectionString: TEST_DATABASE_URL, log: createLogger(() => {}) })
  : null;

after(() => db?.close());

async function withUser(check) {
  const email = `schema-${randomUUID()}@example.com`;
  const { rows } = await db.query(
    'INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id',
    [email, 'hash'],
  );
  try {
    await check(rows[0].id, email);
  } finally {
    await db.query('DELETE FROM users WHERE id = $1', [rows[0].id]);
  }
}

withDb('міграція створила таблиці users, sessions і tasks', async () => {
  const { rows } = await db.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = ANY($1)
     ORDER BY table_name`,
    [['sessions', 'tasks', 'users']],
  );

  assert.deepEqual(
    rows.map((row) => row.table_name),
    ['sessions', 'tasks', 'users'],
  );
});

withDb('email унікальний без урахування регістру', async () => {
  await withUser(async (id, email) => {
    await assert.rejects(
      db.query('INSERT INTO users (email, password_hash) VALUES ($1, $2)', [
        email.toUpperCase(),
        'hash',
      ]),
      { code: '23505' },
    );
  });
});

withDb('нове завдання отримує статус todo і пріоритет medium', async () => {
  await withUser(async (userId) => {
    const { rows } = await db.query(
      'INSERT INTO tasks (user_id, title) VALUES ($1, $2) RETURNING status, priority, deadline',
      [userId, 'A'],
    );

    assert.deepEqual(rows[0], { status: 'todo', priority: 'medium', deadline: null });
  });
});

withDb('CHECK відхиляє невідомий статус, пріоритет і порожню назву', async () => {
  await withUser(async (userId) => {
    const insert = (title, status, priority) =>
      db.query('INSERT INTO tasks (user_id, title, status, priority) VALUES ($1, $2, $3, $4)', [
        userId,
        title,
        status,
        priority,
      ]);

    await assert.rejects(insert('A', 'archived', 'low'), { code: '23514' });
    await assert.rejects(insert('A', 'todo', 'urgent'), { code: '23514' });
    await assert.rejects(insert('   ', 'todo', 'low'), { code: '23514' });
  });
});

withDb('завдання без існуючого власника неможливе', async () => {
  await assert.rejects(db.query(`INSERT INTO tasks (user_id, title) VALUES (2147483647, 'A')`), {
    code: '23503',
  });
});

withDb('видалення користувача каскадно видаляє його завдання й сесії', async () => {
  await withUser(async (userId) => {
    await db.query(`INSERT INTO tasks (user_id, title) VALUES ($1, 'A')`, [userId]);
    await db.query(
      `INSERT INTO sessions (user_id, expires_at) VALUES ($1, now() + interval '1 day')`,
      [userId],
    );

    await db.query('DELETE FROM users WHERE id = $1', [userId]);

    const tasks = await db.query('SELECT 1 FROM tasks WHERE user_id = $1', [userId]);
    const sessions = await db.query('SELECT 1 FROM sessions WHERE user_id = $1', [userId]);
    assert.equal(tasks.rowCount, 0);
    assert.equal(sessions.rowCount, 0);
  });
});
