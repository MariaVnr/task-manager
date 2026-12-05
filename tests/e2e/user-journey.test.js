const test = require('node:test');
const assert = require('node:assert/strict');
const { createApplication } = require('../../src/index');
const { createDb } = require('../../src/shared/db');
const { createLogger } = require('../../src/shared/logger');
const { requireTestDatabaseUrl, resetTestDatabase } = require('../helpers/test-db');
const { startServer, createClient } = require('../helpers/http-client');

const silent = createLogger(() => {});
const inDays = (days) => new Date(Date.now() + days * 86400000).toISOString();

async function startSystem({ reset = true } = {}) {
  const db = createDb({ connectionString: requireTestDatabaseUrl(), log: silent });
  if (reset) {
    await resetTestDatabase(db.pool);
  }
  const app = createApplication({ db, log: silent });
  const server = await startServer(app);

  return {
    db,
    base: server.base,
    client: () => createClient(server.base),
    close: async () => {
      await server.close();
      await db.close();
    },
  };
}

async function registerAndLogin(client, email) {
  const credentials = { email, password: 'password123' };
  assert.equal((await client.post('/auth/register', credentials)).status, 201);
  const login = await client.post('/auth/login', credentials);
  assert.equal(login.status, 200);
  return login;
}

test('E2E: повний шлях користувача від реєстрації до виходу', async (t) => {
  const system = await startSystem();
  t.after(system.close);
  const client = system.client();

  const register = await client.post('/auth/register', {
    email: 'anna@example.com',
    password: 'password123',
  });
  assert.equal(register.status, 201);
  assert.deepEqual(Object.keys(register.body).sort(), ['email', 'id']);

  const stored = await system.db.query('SELECT password_hash FROM users WHERE email = $1', [
    'anna@example.com',
  ]);
  assert.notEqual(stored.rows[0].password_hash, 'password123');

  const login = await client.post('/auth/login', {
    email: 'anna@example.com',
    password: 'password123',
  });
  assert.equal(login.status, 200);
  assert.match(login.setCookie.join(';'), /sid=[0-9a-f-]{36}/);
  assert.match(login.setCookie.join(';'), /HttpOnly/i);

  const first = await client.post('/tasks', { title: '  Buy bread  ', priority: 'high' });
  assert.equal(first.status, 201);
  assert.equal(first.body.title, 'Buy bread');
  assert.equal(first.body.status, 'todo');
  assert.equal(first.body.priority, 'high');
  assert.equal('userId' in first.body, false);

  const second = await client.post('/tasks', {
    title: 'Написати звіт',
    description: 'для курсу',
    deadline: inDays(3),
  });
  assert.equal(second.status, 201);
  assert.equal(second.body.priority, 'medium');

  const list = await client.get('/tasks');
  assert.equal(list.status, 200);
  assert.deepEqual(
    list.body.map((task) => task.title),
    ['Написати звіт', 'Buy bread'],
  );

  const found = await client.get('/tasks?q=BREAD');
  assert.deepEqual(
    found.body.map((task) => task.id),
    [first.body.id],
  );

  const one = await client.get(`/tasks/${second.body.id}`);
  assert.equal(one.status, 200);
  assert.equal(one.body.description, 'для курсу');

  const edited = await client.patch(`/tasks/${first.body.id}`, { title: 'Buy bread and milk' });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.title, 'Buy bread and milk');
  assert.equal(edited.body.priority, 'high');

  const changed = await client.patch(`/tasks/${first.body.id}/status`, { status: 'done' });
  assert.equal(changed.status, 200);
  assert.equal(changed.body.status, 'done');

  const done = await client.get('/tasks?status=done');
  assert.deepEqual(
    done.body.map((task) => task.id),
    [first.body.id],
  );
  const stillTodo = await client.get('/tasks?status=todo&priority=medium');
  assert.deepEqual(
    stillTodo.body.map((task) => task.id),
    [second.body.id],
  );

  assert.equal((await client.del(`/tasks/${first.body.id}`)).status, 204);
  assert.equal((await client.get(`/tasks/${first.body.id}`)).status, 404);
  assert.equal((await client.del(`/tasks/${first.body.id}`)).status, 404);
  const afterDelete = await client.get('/tasks');
  assert.deepEqual(
    afterDelete.body.map((task) => task.id),
    [second.body.id],
  );

  const sid = client.jar.get('sid');
  assert.equal((await client.post('/auth/logout')).status, 204);
  assert.equal((await client.get('/tasks')).status, 401);

  const stale = createClient(system.base);
  stale.jar.set('sid', sid);
  const rejected = await stale.get('/tasks');
  assert.equal(rejected.status, 401);
  assert.equal(rejected.body.error.code, 'UNAUTHORIZED');

  const sessions = await system.db.query('SELECT count(*)::int AS count FROM sessions');
  assert.equal(sessions.rows[0].count, 0);
});

test('E2E: користувач не бачить і не змінює завдання іншого користувача', async (t) => {
  const system = await startSystem();
  t.after(system.close);
  const anna = system.client();
  const olena = system.client();

  await registerAndLogin(anna, 'anna@example.com');
  await registerAndLogin(olena, 'olena@example.com');

  const task = await anna.post('/tasks', { title: 'Приватне завдання' });
  assert.equal(task.status, 201);

  assert.deepEqual((await olena.get('/tasks')).body, []);
  assert.equal((await olena.get(`/tasks/${task.body.id}`)).status, 404);
  assert.equal((await olena.patch(`/tasks/${task.body.id}`, { title: 'Чуже' })).status, 404);
  assert.equal(
    (await olena.patch(`/tasks/${task.body.id}/status`, { status: 'done' })).status,
    404,
  );
  assert.equal((await olena.del(`/tasks/${task.body.id}`)).status, 404);

  const intact = await anna.get(`/tasks/${task.body.id}`);
  assert.equal(intact.status, 200);
  assert.equal(intact.body.title, 'Приватне завдання');
  assert.equal(intact.body.status, 'todo');
});

test('E2E: дані зберігаються в PostgreSQL після перезапуску сервера', async (t) => {
  const before = await startSystem();
  let after = null;
  t.after(async () => {
    await before.close().catch(() => {});
    await after?.close();
  });

  const client = before.client();
  await registerAndLogin(client, 'anna@example.com');
  const created = await client.post('/tasks', { title: 'Переживе перезапуск' });
  assert.equal(created.status, 201);

  await before.close();

  after = await startSystem({ reset: false });
  const fresh = after.client();
  const login = await fresh.post('/auth/login', {
    email: 'anna@example.com',
    password: 'password123',
  });
  assert.equal(login.status, 200);

  const list = await fresh.get('/tasks');
  assert.deepEqual(
    list.body.map((task) => task.title),
    ['Переживе перезапуск'],
  );
});

test('E2E: помилки повертаються в єдиному форматі з requestId', async (t) => {
  const system = await startSystem();
  t.after(system.close);
  const client = system.client();

  const unauthorized = await client.get('/tasks');
  assert.equal(unauthorized.status, 401);
  assert.equal(unauthorized.body.error.code, 'UNAUTHORIZED');
  assert.equal(unauthorized.body.error.requestId, unauthorized.headers.get('x-request-id'));

  const unknown = await client.get('/nope');
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error.code, 'NOT_FOUND');

  await registerAndLogin(client, 'anna@example.com');
  const invalid = await client.post('/tasks', { title: '   ' });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');
  assert.ok(!JSON.stringify(invalid.body).toLowerCase().includes('select '));

  const duplicate = await client.post('/auth/register', {
    email: 'ANNA@example.com',
    password: 'password123',
  });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, 'EMAIL_ALREADY_EXISTS');
});

test('E2E: некоректні дедлайн і назва відхиляються, назва з емодзі зберігається', async (t) => {
  const system = await startSystem();
  t.after(system.close);
  const client = system.client();
  await registerAndLogin(client, 'anna@example.com');

  const impossible = await client.post('/tasks', { title: 'A', deadline: '2999-02-30' });
  assert.equal(impossible.status, 400);
  assert.equal(impossible.body.error.code, 'VALIDATION_ERROR');
  assert.deepEqual((await client.get('/tasks')).body, []);

  const title = '😀'.repeat(255);
  const created = await client.post('/tasks', { title });
  assert.equal(created.status, 201);
  assert.equal((await client.get(`/tasks/${created.body.id}`)).body.title, title);

  const tooLong = await client.post('/tasks', { title: '😀'.repeat(256) });
  assert.equal(tooLong.status, 400);
});
