const test = require('node:test');
const assert = require('node:assert/strict');
const password = require('../../src/auth/password');

test('хеш не містить пароль і збігається лише з правильним паролем', async () => {
  const hash = await password.hash('secret-pass');

  assert.ok(hash.startsWith('$argon2id$'));
  assert.ok(!hash.includes('secret-pass'));
  assert.equal(await password.verify(hash, 'secret-pass'), true);
  assert.equal(await password.verify(hash, 'wrong-pass'), false);
});
