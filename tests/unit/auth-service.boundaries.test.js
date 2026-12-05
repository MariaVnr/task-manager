const test = require('node:test');
const assert = require('node:assert/strict');
const { createAuthService } = require('../../src/auth/service');
const { createMemoryAuthRepository } = require('../../src/auth/repository.memory');

const VALIDATION = { code: 'VALIDATION_ERROR' };
const SESSION_ID = '123e4567-e89b-42d3-a456-426614174000';

function makeHasher() {
  const calls = { hash: [], verify: [] };
  return {
    calls,
    hash: async (password) => {
      calls.hash.push(password);
      return `hashed:${password}`;
    },
    verify: async (hash, password) => {
      calls.verify.push(hash);
      return hash === `hashed:${password}`;
    },
  };
}

function setup(authRepo = createMemoryAuthRepository()) {
  const hasher = makeHasher();
  return { hasher, authRepo, auth: createAuthService({ authRepo, hasher }) };
}

const emailOfLength = (length) => `${'a'.repeat(length - '@example.com'.length)}@example.com`;

test('email: межа довжини 255 символів', async () => {
  const { auth } = setup();

  await auth.register({ email: emailOfLength(255), password: 'password123' });
  await assert.rejects(
    auth.register({ email: emailOfLength(256), password: 'password123' }),
    VALIDATION,
  );
});

test('email: формат перевіряється на всьому рядку, а не на його частині', async () => {
  const { auth } = setup();

  for (const email of ['foo bar@example.com', 'anna@example.com foo', 'anna@@example.com']) {
    await assert.rejects(auth.register({ email, password: 'password123' }), VALIDATION, email);
  }
});

test('email: пробіли по краях обрізаються при реєстрації і при вході', async () => {
  const { auth, authRepo } = setup();

  await auth.register({ email: '  anna@example.com  ', password: 'password123' });
  assert.ok(await authRepo.findUserByEmail('anna@example.com'));

  const login = await auth.login({ email: '  anna@example.com ', password: 'password123' });
  assert.equal(login.user.email, 'anna@example.com');
});

test('пароль: межа 8 символів, не рядок відхиляється', async () => {
  const { auth } = setup();

  await auth.register({ email: 'anna@example.com', password: '12345678' });
  for (const password of ['1234567', 12345678, null, undefined]) {
    await assert.rejects(auth.register({ email: 'olena@example.com', password }), VALIDATION);
  }
});

test('вхід: email або пароль не рядок дає VALIDATION_ERROR', async () => {
  const { auth } = setup();

  await assert.rejects(auth.login({ email: 123, password: 'password123' }), VALIDATION);
  await assert.rejects(auth.login({ email: 'anna@example.com', password: 123 }), VALIDATION);
});

test('вхід неіснуючого користувача все одно перевіряє фіктивний хеш, обчислений один раз', async () => {
  const { auth, hasher } = setup();

  for (let i = 0; i < 2; i++) {
    await assert.rejects(auth.login({ email: 'no@example.com', password: 'password123' }), {
      code: 'UNAUTHORIZED',
    });
  }

  assert.equal(hasher.calls.verify.length, 2);
  assert.ok(hasher.calls.verify.every((hash) => typeof hash === 'string' && hash.length > 0));
  assert.equal(hasher.calls.hash.length, 1);
  assert.ok(hasher.calls.hash[0].length > 0);
});

test('сесія з некоректним форматом id не доходить до сховища', async () => {
  const touched = [];
  const spyRepo = {
    findSession: async (id) => touched.push(['find', id]) && null,
    deleteSession: async (id) => touched.push(['delete', id]),
  };
  const { auth } = setup(spyRepo);

  for (const id of [
    `x${SESSION_ID}`,
    `${SESSION_ID}x`,
    'not-a-uuid',
    42,
    [SESSION_ID],
    undefined,
  ]) {
    await assert.rejects(auth.authenticate(id), { code: 'UNAUTHORIZED' });
    await auth.logout(id);
  }
  assert.deepEqual(touched, []);

  await auth.logout(SESSION_ID);
  await assert.rejects(auth.authenticate(SESSION_ID), { code: 'UNAUTHORIZED' });
  assert.deepEqual(touched, [
    ['delete', SESSION_ID],
    ['find', SESSION_ID],
  ]);
});

test('повідомлення про помилки називають поле, яке не пройшло перевірку', async () => {
  const { auth } = setup();
  const message = async (promise) => {
    try {
      await promise;
    } catch (error) {
      return error.message;
    }
    return '';
  };

  assert.match(
    await message(auth.register({ email: 1, password: 'password123' })),
    /email.*required/,
  );
  assert.match(
    await message(auth.register({ email: 'bad', password: 'password123' })),
    /email.*invalid/,
  );
  assert.match(await message(auth.register({ email: 'a@b.co', password: 'short' })), /password.*8/);
  assert.match(await message(auth.login({})), /email and password/);
  assert.match(
    await message(auth.login({ email: 'no@example.com', password: 'password123' })),
    /Invalid email or password/,
  );
});
