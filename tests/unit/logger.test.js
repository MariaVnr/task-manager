const test = require('node:test');
const assert = require('node:assert/strict');
const { runWithContext, setContextValue } = require('../../src/shared/context');
const { createLogger } = require('../../src/shared/logger');

function makeLogger() {
  const lines = [];
  return { lines, log: createLogger((line) => lines.push(JSON.parse(line))) };
}

test('рядок логу містить requestId та userId з контексту', () => {
  const { lines, log } = makeLogger();
  runWithContext({ requestId: 'r1' }, () => {
    setContextValue('userId', 5);
    log.info('hello');
  });
  assert.equal(lines[0].requestId, 'r1');
  assert.equal(lines[0].userId, 5);
  assert.equal(lines[0].msg, 'hello');
});

test('поза контекстом логер працює без requestId', () => {
  const { lines, log } = makeLogger();
  log.info('startup');
  assert.equal(lines[0].requestId, undefined);
});

test('додаткові поля не перезаписують зарезервовані', () => {
  const { lines, log } = makeLogger();
  runWithContext({ requestId: 'r1' }, () => {
    log.info('x', { requestId: 'fake', sql: 'SELECT 1' });
  });
  assert.equal(lines[0].requestId, 'r1');
  assert.equal(lines[0].sql, 'SELECT 1');
});
