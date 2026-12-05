const test = require('node:test');
const assert = require('node:assert/strict');
const { createApplication } = require('../../src/index');
const { loadConfig } = require('../../src/config');
const { createDb } = require('../../src/shared/db');
const { requireTestDatabaseUrl } = require('../helpers/test-db');

const SHA = 'a'.repeat(40);

async function listen(app) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const close = () =>
    new Promise((resolve) => {
      server.closeAllConnections();
      server.close(resolve);
    });
  return { base, close };
}

test('GET /health: 200 {status: ok} без автентифікації і без звернення до БД', async (t) => {
  const failingDb = {
    query: async () => {
      throw new Error('db must not be used');
    },
  };
  const s = await listen(createApplication({ db: failingDb }));
  t.after(s.close);

  const res = await fetch(`${s.base}/health`);

  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'ok' });
});

test('GET /version: повертає SHA, переданий під час складання', async (t) => {
  const s = await listen(createApplication({ gitSha: SHA }));
  t.after(s.close);

  const res = await fetch(`${s.base}/version`);

  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { sha: SHA });
});

test('GET /version: без SHA повертає unknown', async (t) => {
  const s = await listen(createApplication());
  t.after(s.close);

  const body = await (await fetch(`${s.base}/version`)).json();

  assert.equal(body.sha, 'unknown');
});

test('loadConfig: gitSha береться зі змінної GIT_SHA, за замовчуванням unknown', () => {
  const base = { DATABASE_URL: 'postgres://x' };
  assert.equal(loadConfig({ ...base, GIT_SHA: SHA }).gitSha, SHA);
  assert.equal(loadConfig(base).gitSha, 'unknown');
});

test('GET /ready: 200, коли БД відповідає на SELECT 1', async (t) => {
  const db = createDb({ connectionString: requireTestDatabaseUrl() });
  const s = await listen(createApplication({ db }));
  t.after(async () => {
    await s.close();
    await db.close();
  });

  const res = await fetch(`${s.base}/ready`);

  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'ready' });
});

test('GET /ready: 503 DATABASE_UNAVAILABLE, коли БД недоступна; /health лишається 200', async (t) => {
  const db = createDb({ connectionString: requireTestDatabaseUrl() });
  const s = await listen(createApplication({ db }));
  t.after(s.close);
  await db.close();

  const ready = await fetch(`${s.base}/ready`);
  const body = await ready.json();
  const health = await fetch(`${s.base}/health`);

  assert.equal(ready.status, 503);
  assert.equal(body.error.code, 'DATABASE_UNAVAILABLE');
  assert.ok(body.error.requestId);
  assert.equal(health.status, 200);
});

test('службові ендпойнти доступні без сесії (не 401)', async (t) => {
  const s = await listen(createApplication());
  t.after(s.close);

  for (const path of ['/health', '/ready', '/version']) {
    const res = await fetch(`${s.base}${path}`);
    assert.equal(res.status, 200, path);
  }
});
