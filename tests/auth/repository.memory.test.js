const test = require('node:test');
const assert = require('node:assert/strict');
const { createMemoryAuthRepository } = require('../../src/auth/repository.memory');

test('дубль email (без урахування регістру) кидає EMAIL_ALREADY_EXISTS', async () => {
  const repo = createMemoryAuthRepository();
  await repo.createUser({ email: 'Anna@Example.com', passwordHash: 'h' });

  await assert.rejects(repo.createUser({ email: 'anna@example.com', passwordHash: 'h' }), {
    code: 'EMAIL_ALREADY_EXISTS',
  });
});

test('пошук користувача за email не залежить від регістру', async () => {
  const repo = createMemoryAuthRepository();
  await repo.createUser({ email: 'Anna@Example.com', passwordHash: 'h' });

  const user = await repo.findUserByEmail('anna@example.com');
  assert.equal(user.email, 'Anna@Example.com');
  assert.equal(await repo.findUserByEmail('nobody@example.com'), null);
});

test('прострочена сесія не повертається', async () => {
  let current = new Date('2026-01-01T00:00:00Z');
  const repo = createMemoryAuthRepository({ now: () => current });
  const session = await repo.createSession(1);

  assert.ok(await repo.findSession(session.id));
  current = new Date('2026-01-09T00:00:00Z');
  assert.equal(await repo.findSession(session.id), null);
});

test('deleteSession повертає true лише для існуючої сесії', async () => {
  const repo = createMemoryAuthRepository();
  const session = await repo.createSession(1);

  assert.equal(await repo.deleteSession(session.id), true);
  assert.equal(await repo.deleteSession(session.id), false);
});
