const nodeTest = require('node:test');
const assert = require('node:assert/strict');
const { createApplication } = require('../../src/index');
const { createDb } = require('../../src/shared/db');
const { createLogger } = require('../../src/shared/logger');
const { resetTestDatabase } = require('../helpers/test-db');

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const tick = () => new Promise((resolve) => setTimeout(resolve, 20));
const inDays = (days) => new Date(Date.now() + days * 86400000).toISOString();

async function startApiFor(storage, { makeDb, ...options } = {}) {
  const lines = [];
  const log = createLogger((line) => lines.push(JSON.parse(line)));

  let db = null;
  if (makeDb) {
    db = makeDb(log);
  } else if (storage === 'postgres') {
    db = createDb({ connectionString: TEST_DATABASE_URL, log });
  }
  if (storage === 'postgres') {
    await resetTestDatabase(db.pool);
  }

  const app = createApplication({ ...options, db: db ?? undefined, log });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  function client() {
    const jar = new Map();

    async function request(method, path, body) {
      const headers = {};
      let payload;
      if (body !== undefined) {
        headers['content-type'] = 'application/json';
        payload = typeof body === 'string' ? body : JSON.stringify(body);
      }
      if (jar.size > 0) {
        headers.cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
      }

      const res = await fetch(base + path, { method, headers, body: payload });
      const setCookie = res.headers.getSetCookie();
      for (const line of setCookie) {
        const pair = line.split(';')[0];
        const index = pair.indexOf('=');
        const name = pair.slice(0, index);
        const value = pair.slice(index + 1);
        if (value === '') {
          jar.delete(name);
        } else {
          jar.set(name, value);
        }
      }

      const text = await res.text();
      return {
        status: res.status,
        body: text ? JSON.parse(text) : null,
        headers: res.headers,
        setCookie,
      };
    }

    return {
      jar,
      get: (path) => request('GET', path),
      post: (path, body) => request('POST', path, body),
      patch: (path, body) => request('PATCH', path, body),
      del: (path) => request('DELETE', path),
    };
  }

  const close = async () => {
    await new Promise((resolve) => {
      server.closeAllConnections();
      server.close(resolve);
    });
    await db?.close();
  };

  return { client, lines, close };
}

async function signIn(c, email = 'anna@example.com') {
  const credentials = { email, password: 'password123' };
  assert.equal((await c.post('/auth/register', credentials)).status, 201);
  assert.equal((await c.post('/auth/login', credentials)).status, 200);
}

function defineScenarios(storage) {
  const skip = storage === 'postgres' && !TEST_DATABASE_URL;
  const test = (name, fn) => nodeTest(`${storage}: ${name}`, { skip }, fn);
  const startApi = (options) => startApiFor(storage, options);

  test('реєстрація: успіх, дубль без урахування регістру, некоректні дані', async (t) => {
    const api = await startApi();
    t.after(api.close);
    const c = api.client();

    const created = await c.post('/auth/register', {
      email: 'anna@example.com',
      password: 'password123',
    });
    assert.equal(created.status, 201);
    assert.deepEqual(Object.keys(created.body).sort(), ['email', 'id']);

    const duplicate = await c.post('/auth/register', {
      email: 'ANNA@example.com',
      password: 'password123',
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.error.code, 'EMAIL_ALREADY_EXISTS');

    const invalid = await c.post('/auth/register', { email: 'bad', password: 'short' });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');
  });

  test('вхід: cookie має потрібні прапорці, помилки однакові для email і пароля', async (t) => {
    const api = await startApi({ cookieOptions: { secure: true } });
    t.after(api.close);
    const c = api.client();
    await c.post('/auth/register', { email: 'anna@example.com', password: 'password123' });

    const ok = await c.post('/auth/login', { email: 'anna@example.com', password: 'password123' });
    assert.equal(ok.status, 200);
    assert.match(ok.setCookie[0], /^sid=[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/);
    assert.match(ok.setCookie[0], /HttpOnly/);
    assert.match(ok.setCookie[0], /SameSite=Lax/);
    assert.match(ok.setCookie[0], /Secure/);

    const wrongPassword = await api
      .client()
      .post('/auth/login', { email: 'anna@example.com', password: 'wrong-password' });
    const unknownEmail = await api
      .client()
      .post('/auth/login', { email: 'nobody@example.com', password: 'password123' });
    assert.equal(wrongPassword.status, 401);
    assert.equal(unknownEmail.status, 401);
    assert.equal(wrongPassword.body.error.message, unknownEmail.body.error.message);
  });

  test('завдання без чинної сесії недоступні (відсутня, сміття, невідома)', async (t) => {
    const api = await startApi();
    t.after(api.close);
    const c = api.client();

    assert.equal((await c.get('/tasks')).status, 401);

    c.jar.set('sid', 'garbage');
    const garbage = await c.get('/tasks');
    assert.equal(garbage.status, 401);
    assert.equal(garbage.body.error.code, 'UNAUTHORIZED');

    c.jar.set('sid', '11111111-1111-1111-1111-111111111111');
    assert.equal((await c.get('/tasks')).status, 401);
  });

  test('повний цикл завдання: створення, перегляд, редагування, статус, видалення', async (t) => {
    const api = await startApi();
    t.after(api.close);
    const c = api.client();
    await signIn(c);

    const created = await c.post('/tasks', {
      title: 'Write report',
      priority: 'high',
      deadline: inDays(1),
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.status, 'todo');
    assert.equal(created.body.priority, 'high');
    assert.equal('userId' in created.body, false);
    const id = created.body.id;

    const list = await c.get('/tasks');
    assert.equal(list.status, 200);
    assert.equal(list.body.length, 1);

    assert.equal((await c.get(`/tasks/${id}`)).body.title, 'Write report');

    const edited = await c.patch(`/tasks/${id}`, { title: 'Write final report' });
    assert.equal(edited.status, 200);
    assert.equal(edited.body.title, 'Write final report');
    assert.equal(edited.body.priority, 'high');

    const done = await c.patch(`/tasks/${id}/status`, { status: 'done' });
    assert.equal(done.body.status, 'done');
    const reopened = await c.patch(`/tasks/${id}/status`, { status: 'todo' });
    assert.equal(reopened.body.status, 'todo');

    const removed = await c.del(`/tasks/${id}`);
    assert.equal(removed.status, 204);
    assert.equal(removed.body, null);
    assert.equal((await c.get(`/tasks/${id}`)).status, 404);
    assert.equal((await c.del(`/tasks/${id}`)).status, 404);
    assert.deepEqual((await c.get('/tasks')).body, []);
  });

  test('користувач не бачить і не змінює чужі завдання', async (t) => {
    const api = await startApi();
    t.after(api.close);
    const alice = api.client();
    const bob = api.client();
    await signIn(alice, 'alice@example.com');
    await signIn(bob, 'bob@example.com');
    const { body: task } = await alice.post('/tasks', { title: 'Private' });

    assert.deepEqual((await bob.get('/tasks')).body, []);
    assert.equal((await bob.get(`/tasks/${task.id}`)).status, 404);
    assert.equal((await bob.patch(`/tasks/${task.id}`, { title: 'Hacked' })).status, 404);
    assert.equal((await bob.patch(`/tasks/${task.id}/status`, { status: 'done' })).status, 404);
    assert.equal((await bob.del(`/tasks/${task.id}`)).status, 404);
    assert.equal((await alice.get(`/tasks/${task.id}`)).body.title, 'Private');
  });

  test('пошук і фільтрація працюють разом, некоректні параметри дають 400', async (t) => {
    const api = await startApi();
    t.after(api.close);
    const c = api.client();
    await signIn(c);
    await c.post('/tasks', { title: 'Write report', priority: 'high', deadline: inDays(2) });
    await c.post('/tasks', { title: 'Buy milk', priority: 'low' });
    const { body: third } = await c.post('/tasks', {
      title: 'Send REPORT',
      priority: 'low',
      deadline: inDays(30),
    });
    await c.patch(`/tasks/${third.id}/status`, { status: 'done' });

    const titles = async (query) =>
      (await c.get(`/tasks${query}`)).body.map((task) => task.title).sort();

    assert.deepEqual(await titles('?q=report'), ['Send REPORT', 'Write report']);
    assert.deepEqual(await titles('?priority=low'), ['Buy milk', 'Send REPORT']);
    assert.deepEqual(await titles('?status=done'), ['Send REPORT']);
    assert.deepEqual(await titles('?q=report&priority=low'), ['Send REPORT']);
    assert.deepEqual(await titles(`?due_before=${encodeURIComponent(inDays(10))}`), [
      'Write report',
    ]);
    assert.deepEqual(await titles('?q=nothing'), []);

    assert.equal((await c.get('/tasks?status=archived')).status, 400);
    assert.equal((await c.get('/tasks?due_before=soon')).status, 400);
    assert.equal((await c.get('/tasks?q=a&q=b')).status, 400);
  });

  test('некоректні дані: id, JSON, порожнє тіло', async (t) => {
    const api = await startApi();
    t.after(api.close);
    const c = api.client();
    await signIn(c);

    assert.equal((await c.get('/tasks/abc')).status, 400);
    assert.equal((await c.get('/tasks/2147483648')).status, 400);
    assert.equal((await c.post('/tasks', '{bad')).status, 400);
    assert.equal((await c.post('/tasks')).status, 400);
    assert.equal((await c.post('/tasks', { title: '' })).status, 400);
    assert.equal(
      (await c.post('/tasks', { title: 'A', deadline: '2020-01-01T00:00:00Z' })).status,
      400,
    );
  });

  test('вихід видаляє сесію; вихід без сесії не є помилкою', async (t) => {
    const api = await startApi();
    t.after(api.close);
    const c = api.client();
    await signIn(c);
    const oldSession = c.jar.get('sid');

    const logout = await c.post('/auth/logout');
    assert.equal(logout.status, 204);
    assert.equal(c.jar.has('sid'), false);
    assert.equal((await c.get('/tasks')).status, 401);

    c.jar.set('sid', oldSession);
    assert.equal((await c.get('/tasks')).status, 401);

    assert.equal((await api.client().post('/auth/logout')).status, 204);
  });

  test('кожен рядок логу має requestId, а після автентифікації й userId', async (t) => {
    const api = await startApi();
    t.after(api.close);
    const c = api.client();
    await signIn(c);
    api.lines.length = 0;

    const res = await c.get('/tasks');
    await tick();

    assert.ok(api.lines.length > 0);
    const requestId = res.headers.get('x-request-id');
    assert.ok(api.lines.every((line) => line.requestId === requestId));
    const finished = api.lines.find((line) => line.msg === 'request finished');
    assert.equal(typeof finished.userId, 'number');
  });

  test('ідемпотентність: повторний статус, повторне видалення, повторний вихід', async (t) => {
    const api = await startApi();
    t.after(api.close);
    const c = api.client();
    await signIn(c);
    const { body: task } = await c.post('/tasks', { title: 'Repeat me' });

    const first = await c.patch(`/tasks/${task.id}/status`, { status: 'done' });
    const second = await c.patch(`/tasks/${task.id}/status`, { status: 'done' });
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(second.body.status, 'done');

    assert.equal((await c.del(`/tasks/${task.id}`)).status, 204);
    assert.equal((await c.del(`/tasks/${task.id}`)).status, 404);

    assert.equal((await c.post('/auth/logout')).status, 204);
    assert.equal((await c.post('/auth/logout')).status, 204);
  });
}

defineScenarios('memory');
defineScenarios('postgres');

nodeTest(
  'postgres: кожен рядок логу має requestId, а вхід виконується однією транзакцією',
  { skip: !TEST_DATABASE_URL },
  async (t) => {
    const api = await startApiFor('postgres');
    t.after(api.close);
    const c = api.client();
    await signIn(c);
    api.lines.length = 0;

    const res = await c.post('/auth/login', {
      email: 'anna@example.com',
      password: 'password123',
    });
    await tick();

    const requestId = res.headers.get('x-request-id');
    assert.ok(api.lines.every((line) => line.requestId === requestId));
    const sql = api.lines.filter((line) => line.msg === 'sql').map((line) => line.sql);
    assert.deepEqual(
      sql.map((text) => text.split(' ')[0]),
      ['SELECT', 'BEGIN', 'DELETE', 'INSERT', 'COMMIT'],
    );
  },
);

nodeTest(
  'БД недоступна: 503 у єдиному форматі, повтори читання, requestId у кожному рядку',
  async (t) => {
    const api = await startApiFor('memory', {
      makeDb: (log) =>
        createDb({
          connectionString: 'postgres://user:pass@127.0.0.1:1/none',
          log,
          retryDelaysMs: [1, 1],
        }),
    });
    t.after(api.close);
    const c = api.client();

    const login = await c.post('/auth/login', {
      email: 'anna@example.com',
      password: 'password123',
    });
    assert.equal(login.status, 503);
    assert.equal(login.body.error.code, 'DATABASE_UNAVAILABLE');
    assert.equal(login.body.error.requestId, login.headers.get('x-request-id'));
    assert.ok(!JSON.stringify(login.body).includes('127.0.0.1'));

    c.jar.set('sid', '11111111-1111-1111-1111-111111111111');
    assert.equal((await c.get('/tasks')).status, 503);
    await tick();

    assert.ok(api.lines.every((line) => typeof line.requestId === 'string'));
    assert.ok(api.lines.some((line) => line.msg === 'sql failed'));
    assert.equal(api.lines.filter((line) => line.msg === 'sql retry').length, 4);
  },
);

nodeTest(
  'postgres: кількість SQL-запитів на GET /tasks не залежить від кількості задач',
  { skip: !TEST_DATABASE_URL },
  async (t) => {
    const api = await startApiFor('postgres');
    t.after(api.close);
    const c = api.client();
    await signIn(c);

    const sqlFor = async () => {
      api.lines.length = 0;
      const res = await c.get('/tasks');
      await tick();
      const requestId = res.headers.get('x-request-id');
      return api.lines.filter((line) => line.msg === 'sql' && line.requestId === requestId).length;
    };

    await c.post('/tasks', { title: 'One' });
    const withOne = await sqlFor();

    for (let i = 0; i < 20; i += 1) {
      await c.post('/tasks', { title: `Task ${i}` });
    }
    const withMany = await sqlFor();

    assert.equal(withOne, 2);
    assert.equal(withMany, withOne);
  },
);
