const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createDb } = require('../../src/shared/db');
const { createLogger } = require('../../src/shared/logger');
const { createPgTasksRepository } = require('../../src/tasks/repository.pg');
const { createMemoryTasksRepository } = require('../../src/tasks/repository.memory');
const { requireTestDatabaseUrl } = require('../helpers/test-db');

const TEST_DATABASE_URL = requireTestDatabaseUrl();
const db = TEST_DATABASE_URL
  ? createDb({ connectionString: TEST_DATABASE_URL, log: createLogger(() => {}) })
  : null;

after(() => db?.close());

test('пагінація: PostgreSQL і сховище в пам’яті повертають однакові сторінки', async () => {
  const { rows } = await db.query(
    'INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id',
    [`page-${randomUUID()}@example.com`, 'h'],
  );
  const userId = rows[0].id;
  const pg = createPgTasksRepository({ db });
  const memory = createMemoryTasksRepository();

  try {
    for (let i = 1; i <= 12; i += 1) {
      await pg.insert(userId, { title: `Task ${i}` });
      await memory.insert(userId, { title: `Task ${i}` });
    }

    const titles = async (repo, filter) => (await repo.list(userId, filter)).map((t) => t.title);

    assert.equal((await pg.list(userId, {})).length, 12);
    assert.deepEqual(await titles(pg, { limit: 5 }), await titles(memory, { limit: 5 }));
    assert.deepEqual(
      await titles(pg, { limit: 5, offset: 5 }),
      await titles(memory, { limit: 5, offset: 5 }),
    );
    assert.equal((await pg.list(userId, { limit: 5, offset: 10 })).length, 2);
    assert.equal((await pg.list(userId, { limit: 5, offset: 100 })).length, 0);
  } finally {
    await db.query('DELETE FROM users WHERE id = $1', [userId]);
  }
});
