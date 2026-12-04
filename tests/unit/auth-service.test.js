const test = require('node:test');
const assert = require('node:assert/strict');
const { createAuthService } = require('../../src/auth/service');
const { createMemoryAuthRepository } = require('../../src/auth/repository.memory');

const fakeHasher = {
  hash: async (password) => `hashed:${password}`,
  verify: async (hash, password) => hash === `hashed:${password}`,
};

function setup(options) {
  const authRepo = createMemoryAuthRepository(options);
  const auth = createAuthService({ authRepo, hasher: fakeHasher });
  return { authRepo, auth };
}

const credentials = { email: 'anna@example.com', password: 'password123' };

test('реєстрація зберігає хеш, а не пароль, і не повертає його', async () => {
  const { auth, authRepo } = setup();

  const user = await auth.register(credentials);

  assert.deepEqual(Object.keys(user).sort(), ['email', 'id']);
  const stored = await authRepo.findUserByEmail(credentials.email);
  assert.notEqual(stored.passwordHash, credentials.password);
});

test('реєстрація відхиляє некоректний email і короткий пароль', async () => {
  const { auth } = setup();

  await assert.rejects(auth.register({ email: 'not-an-email', password: 'password123' }), {
    code: 'VALIDATION_ERROR',
  });
  await assert.rejects(auth.register({ email: 'a@example.com', password: 'short' }), {
    code: 'VALIDATION_ERROR',
  });
  await assert.rejects(auth.register({}), { code: 'VALIDATION_ERROR' });
});

test('повторна реєстрація з тим самим email відхиляється', async () => {
  const { auth } = setup();
  await auth.register(credentials);

  await assert.rejects(auth.register({ ...credentials, email: 'ANNA@example.com' }), {
    code: 'EMAIL_ALREADY_EXISTS',
  });
});

test('вхід створює сесію з ідентифікатором-UUID', async () => {
  const { auth } = setup();
  await auth.register(credentials);

  const result = await auth.login(credentials);

  assert.match(result.sessionId, /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  assert.equal(result.user.email, credentials.email);
});

test('невірний пароль і невідомий email дають однакову помилку', async () => {
  const { auth } = setup();
  await auth.register(credentials);

  const wrongPassword = await auth
    .login({ email: credentials.email, password: 'wrong-password' })
    .catch((error) => error);
  const unknownEmail = await auth
    .login({ email: 'nobody@example.com', password: 'password123' })
    .catch((error) => error);

  assert.equal(wrongPassword.code, 'UNAUTHORIZED');
  assert.equal(unknownEmail.code, 'UNAUTHORIZED');
  assert.equal(wrongPassword.message, unknownEmail.message);
});

test('вхід без email або пароля дає VALIDATION_ERROR', async () => {
  const { auth } = setup();

  await assert.rejects(auth.login({ email: 'a@example.com' }), { code: 'VALIDATION_ERROR' });
});

test('authenticate повертає userId для чинної сесії', async () => {
  const { auth } = setup();
  const user = await auth.register(credentials);
  const { sessionId } = await auth.login(credentials);

  const result = await auth.authenticate(sessionId);

  assert.equal(result.userId, user.id);
});

test('authenticate відхиляє невалідний формат, невідому й прострочену сесію', async () => {
  let current = new Date('2026-01-01T00:00:00Z');
  const { auth } = setup({ now: () => current });
  await auth.register(credentials);
  const { sessionId } = await auth.login(credentials);

  await assert.rejects(auth.authenticate('garbage'), { code: 'UNAUTHORIZED' });
  await assert.rejects(auth.authenticate(undefined), { code: 'UNAUTHORIZED' });
  await assert.rejects(auth.authenticate('11111111-1111-1111-1111-111111111111'), {
    code: 'UNAUTHORIZED',
  });

  current = new Date('2026-01-09T00:00:00Z');
  await assert.rejects(auth.authenticate(sessionId), { code: 'UNAUTHORIZED' });
});

test('після виходу сесія більше не діє, а вихід без сесії не є помилкою', async () => {
  const { auth } = setup();
  await auth.register(credentials);
  const { sessionId } = await auth.login(credentials);

  await auth.logout(sessionId);
  await assert.rejects(auth.authenticate(sessionId), { code: 'UNAUTHORIZED' });

  await auth.logout(sessionId);
  await auth.logout(undefined);
});
