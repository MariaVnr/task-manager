const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createDb } = require('../../src/shared/db');
const { createLogger } = require('../../src/shared/logger');
const { runWithContext } = require('../../src/shared/context');

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const withDb = TEST_DATABASE_URL ? test : test.skip;

const lines = [];
const log = createLogger((line) => lines.push(JSON.parse(line)));
const db = TEST_DATABASE_URL ? createDb({ connectionString: TEST_DATABASE_URL, log }) : null;

after(() => db?.close());

test('createDb вимагає рядок підключення', () => {
  assert.throws(() => createDb({}), /connectionString/);
});

test('недоступна БД дає DATABASE_UNAVAILABLE (503) і для запиту, і для перевірки старту', async () => {
  const silent = createLogger(() => {});
  const unavailable = createDb({
    connectionString: 'postgres://user:pass@127.0.0.1:1/none',
    log: silent,
  });

  try {
    await assert.rejects(unavailable.query('SELECT 1'), {
      code: 'DATABASE_UNAVAILABLE',
      status: 503,
    });
    await assert.rejects(unavailable.verify(), { code: 'DATABASE_UNAVAILABLE' });
  } finally {
    await unavailable.close();
  }
});
test('читальний запит повторюється двічі, а запит зі зміною даних не повторюється', async () => {
  const unavailableLines = [];
  const unavailable = createDb({
    connectionString: 'postgres://user:pass@127.0.0.1:1/none',
    log: createLogger((line) => unavailableLines.push(JSON.parse(line))),
    retryDelaysMs: [1, 1],
  });
  const retries = () => unavailableLines.filter((line) => line.msg === 'sql retry').length;

  try {
    await assert.rejects(unavailable.query('SELECT 1', [], { retry: true }), {
      code: 'DATABASE_UNAVAILABLE',
    });
    assert.equal(retries(), 2);

    unavailableLines.length = 0;
    await assert.rejects(unavailable.query('SELECT 1'), { code: 'DATABASE_UNAVAILABLE' });
    assert.equal(retries(), 0);
  } finally {
    await unavailable.close();
  }
});

withDb('verify проходить, коли БД доступна', async () => {
  await db.verify();
});

withDb(
  'запит логується з requestId, текстом SQL і кількістю рядків, без значень параметрів',
  async () => {
    lines.length = 0;

    const result = await runWithContext({ requestId: 'req-1' }, () =>
      db.query('SELECT $1::text AS value', ['super-secret-value']),
    );

    assert.equal(result.rows[0].value, 'super-secret-value');
    const entry = lines.find((line) => line.msg === 'sql');
    assert.equal(entry.requestId, 'req-1');
    assert.equal(entry.sql, 'SELECT $1::text AS value');
    assert.equal(entry.rowCount, 1);
    assert.equal(entry.paramCount, 1);
    assert.ok(!JSON.stringify(lines).includes('super-secret-value'));
  },
);

withDb('помилка SQL передається далі з кодом PostgreSQL і логується', async () => {
  lines.length = 0;

  await assert.rejects(db.query('SELEC 1'), { code: '42601' });

  assert.ok(lines.some((line) => line.msg === 'sql failed' && line.code === '42601'));
});
withDb('транзакція: помилка всередині скасовує всі зміни', async () => {
  const email = `tx-${randomUUID()}@example.com`;

  await assert.rejects(
    db.transaction(async () => {
      await db.query('INSERT INTO users (email, password_hash) VALUES ($1, $2)', [email, 'h']);
      throw new Error('boom');
    }),
    { message: 'boom' },
  );

  const { rows } = await db.query('SELECT 1 FROM users WHERE email = $1', [email]);
  assert.equal(rows.length, 0);
});

withDb('транзакція: успіх фіксує зміни, усі запити йдуть одним з єднанням', async () => {
  const email = `tx-ok-${randomUUID()}@example.com`;

  await db.transaction(async () => {
    await db.query('INSERT INTO users (email, password_hash) VALUES ($1, $2)', [email, 'h']);
    const first = await db.query('SELECT pg_backend_pid() AS pid');
    const second = await db.query('SELECT pg_backend_pid() AS pid');
    assert.equal(first.rows[0].pid, second.rows[0].pid);
  });

  const { rows } = await db.query('SELECT 1 FROM users WHERE email = $1', [email]);
  assert.equal(rows.length, 1);
  await db.query('DELETE FROM users WHERE email = $1', [email]);
});

withDb('транзакція: BEGIN, запити та COMMIT мають один requestId', async () => {
  lines.length = 0;

  await runWithContext({ requestId: 'req-tx' }, () =>
    db.transaction(async () => {
      await db.query('SELECT 1');
    }),
  );

  const sqlLines = lines.filter((line) => line.msg === 'sql');
  assert.deepEqual(
    sqlLines.map((line) => line.sql),
    ['BEGIN', 'SELECT 1', 'COMMIT'],
  );
  assert.ok(sqlLines.every((line) => line.requestId === 'req-tx'));
});

withDb('транзакція: помилка запиту дає ROLLBACK, а client повертається в пул', async () => {
  lines.length = 0;

  await assert.rejects(
    db.transaction(async () => {
      await db.query('SELEC 1');
    }),
    { code: '42601' },
  );

  assert.ok(lines.some((line) => line.msg === 'sql' && line.sql === 'ROLLBACK'));
  await db.verify(); // пул працює після відкоту
});
