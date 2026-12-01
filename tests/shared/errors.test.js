const test = require('node:test');
const assert = require('node:assert/strict');
const {
  AppError,
  ValidationError,
  Unauthorized,
  NotFound,
  Conflict,
  ServiceUnavailable,
} = require('../../src/shared/errors');

test('помилки мають код і HTTP-статус зі spec', () => {
  assert.deepEqual(
    [new ValidationError().status, new ValidationError().code],
    [400, 'VALIDATION_ERROR'],
  );
  assert.deepEqual([new Unauthorized().status, new Unauthorized().code], [401, 'UNAUTHORIZED']);
  assert.deepEqual([new NotFound().status, new NotFound().code], [404, 'NOT_FOUND']);
  assert.deepEqual(
    [new Conflict('EMAIL_ALREADY_EXISTS').status, new Conflict('EMAIL_ALREADY_EXISTS').code],
    [409, 'EMAIL_ALREADY_EXISTS'],
  );
  assert.deepEqual(
    [new ServiceUnavailable().status, new ServiceUnavailable().code],
    [503, 'DATABASE_UNAVAILABLE'],
  );
});

test('усі помилки є AppError', () => {
  assert.ok(new NotFound() instanceof AppError);
  assert.ok(new NotFound() instanceof Error);
});
