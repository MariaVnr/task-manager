const test = require('node:test');
const assert = require('node:assert/strict');
const { createApplication } = require('../../src/index');

test('smoke: застосунок збирається із модулів auth і tasks', () => {
  const app = createApplication();
  assert.equal(typeof app.listen, 'function');
});
