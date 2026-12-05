const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_TITLE_LENGTH,
  parseId,
  parseDate,
  validateTitle,
} = require('../../src/tasks/validation');

const VALIDATION = { code: 'VALIDATION_ERROR' };

test('parseDate: дата, якої немає в календарі, відхиляється', () => {
  for (const value of [
    '2026-02-30',
    '2026-02-29',
    '2026-04-31',
    '2026-13-01',
    '2026-00-10',
    '2026-06-00',
    '2026-06-05T24:00:00Z',
    '2026-06-05T10:60:00Z',
    '2026-06-05T10:00:60Z',
    '2026-06-05T10:00:00+24:00',
    '2026-06-05T10:00:00+05:60',
  ]) {
    assert.throws(() => parseDate(value, 'deadline'), VALIDATION, value);
  }
});

test('parseDate: існуючі дати, зокрема 29 лютого високосного року, приймаються', () => {
  assert.equal(parseDate('2028-02-29', 'deadline').toISOString(), '2028-02-29T00:00:00.000Z');
  assert.equal(parseDate('2026-12-31', 'deadline').toISOString(), '2026-12-31T00:00:00.000Z');
  assert.equal(
    parseDate('2026-06-05T23:59:59Z', 'deadline').toISOString(),
    '2026-06-05T23:59:59.000Z',
  );
  assert.equal(
    parseDate('2026-06-05T10:00:00+23:59', 'deadline').toISOString(),
    '2026-06-04T10:01:00.000Z',
  );
});

test('validateTitle: довжина рахується в символах, а не в кодових одиницях UTF-16', () => {
  const emoji = '😀';
  assert.equal(validateTitle(emoji.repeat(MAX_TITLE_LENGTH)), emoji.repeat(MAX_TITLE_LENGTH));
  assert.throws(() => validateTitle(emoji.repeat(MAX_TITLE_LENGTH + 1)), VALIDATION);
});

test('parseId: масиви, обʼєкти та інші типи відхиляються', () => {
  for (const value of [[5], ['5'], { toString: () => '5' }, true, 5n, new String('5')]) {
    assert.throws(() => parseId(value), {
      ...VALIDATION,
      message: 'id must be a positive integer',
    });
  }
});
