const test = require('node:test');
const assert = require('node:assert');

test('audit: deliberately failing test', () => {
  assert.strictEqual(1, 2);
});
