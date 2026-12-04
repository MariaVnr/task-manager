const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createDb } = require('../../src/shared/db');
const { createLogger } = require('../../src/shared/logger');
const { runWithContext } = require('../../src/shared/context');
const { createPgTasksRepository } = require('../../src/tasks/repository.pg');

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const withDb = TEST_DATABASE_URL ? test : test.skip;

const lines = [];
const db = TEST_DATABASE_URL
  ? createDb({
      connectionString: TEST_DATABASE_URL,
      log: createLogger((line) => lines.push(JSON.parse(line))),
    })
  : null;

after(() => db?.close());

const sqlCount = (requestId) =>
  lines.filter((line) => line.msg === 'sql' && line.requestId === requestId).length;

withDb('N+1: наївний список дає 1+N запитів, поточна реалізація один', async () => {
  const email = `n1-${randomUUID()}@example.com`;
  const { rows } = await db.query(
    'INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id',
    [email, 'h'],
  );
  const userId = rows[0].id;
  const repo = createPgTasksRepository({ db });

  try {
    const taskCount = 5;
    for (let i = 0; i < taskCount; i += 1) {
      await repo.insert(userId, { title: `Task ${i}` });
    }

    // Наївний варіант: спочатку id, потім окремий запит на кожну задачу
    await runWithContext({ requestId: 'naive' }, async () => {
      const ids = await db.query('SELECT id FROM tasks WHERE user_id = $1', [userId]);
      for (const { id } of ids.rows) {
        await repo.findById(userId, id);
      }
    });

    // Поточна реалізація: один запит незалежно від кількості задач
    await runWithContext({ requestId: 'current' }, () => repo.list(userId));

    assert.equal(sqlCount('naive'), taskCount + 1);
    assert.equal(sqlCount('current'), 1);
  } finally {
    await db.query('DELETE FROM users WHERE id = $1', [userId]);
  }
});
