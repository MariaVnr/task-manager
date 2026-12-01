const test = require('node:test');
const assert = require('node:assert/strict');
const {
  runWithContext,
  getContext,
  setContextValue,
  requireUserId,
} = require('../../src/shared/context');

test("поза контекстом getContext повертає порожній об'єкт", () => {
  assert.deepEqual(getContext(), {});
});

test("контекст зберігається після await, а userId дописується в той самий об'єкт", async () => {
  await runWithContext({ requestId: 'r1' }, async () => {
    await new Promise((resolve) => setImmediate(resolve));
    setContextValue('userId', 7);
    assert.deepEqual(getContext(), { requestId: 'r1', userId: 7 });
  });
});

test('паралельні запити не змішують контексти', async () => {
  const run = (id) =>
    runWithContext({ requestId: id }, async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return getContext().requestId;
    });
  const result = await Promise.all([run('a'), run('b')]);
  assert.deepEqual(result, ['a', 'b']);
});

test('requireUserId повертає userId з контексту', () => {
  runWithContext({ requestId: 'r', userId: 3 }, () => {
    assert.equal(requireUserId(), 3);
  });
});

test('requireUserId без користувача кидає UNAUTHORIZED', () => {
  assert.throws(() => requireUserId(), { code: 'UNAUTHORIZED' });
  runWithContext({ requestId: 'r' }, () => {
    assert.throws(() => requireUserId(), { code: 'UNAUTHORIZED' });
  });
});
