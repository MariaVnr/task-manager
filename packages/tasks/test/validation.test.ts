import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STATUSES,
  PRIORITIES,
  MAX_TITLE_LENGTH,
  MAX_ID,
  requireObject,
  parseId,
  parseDate,
  validateTitle,
  validateDescription,
  validateEnum,
} from '../src/validation.ts';

const VALIDATION = { code: 'VALIDATION_ERROR' };

function rejects(fn: (value: unknown) => unknown, values: unknown[]) {
  for (const value of values) {
    assert.throws(() => fn(value), VALIDATION, `значення: ${String(value)}`);
  }
}

test('parseId: приймає додатні цілі числа', () => {
  assert.equal(parseId('1'), 1);
  assert.equal(parseId(1), 1);
  assert.equal(parseId('42'), 42);
});

test('parseId: верхня межа MAX_ID допустима, MAX_ID + 1 ні', () => {
  assert.equal(parseId(String(MAX_ID)), MAX_ID);
  assert.throws(() => parseId(String(MAX_ID + 1)), VALIDATION);
  assert.throws(() => parseId('99999999999999999999'), VALIDATION);
});

test('parseId: відхиляє нуль, мінус і некоректні формати', () => {
  rejects(parseId, [
    '0',
    '-1',
    '01',
    '1.5',
    '1e3',
    '+1',
    '0x1',
    '',
    ' ',
    ' 1',
    'abc',
    undefined,
    null,
  ]);
});

test('parseId: повідомлення про помилку', () => {
  assert.throws(() => parseId('abc'), { message: 'id must be a positive integer' });
});

test('validateTitle: відхиляє не рядки', () => {
  for (const value of [undefined, null, 123, {}, []]) {
    assert.throws(() => validateTitle(value), { ...VALIDATION, message: 'title is required' });
  }
});

test('validateTitle: відхиляє порожню назву й назву з самих пробілів', () => {
  rejects(validateTitle, ['', ' ', '   ', '\t\n']);
});

test('validateTitle: нижня межа в 1 символ допустима', () => {
  assert.equal(validateTitle('a'), 'a');
});

test('validateTitle: верхня межа MAX_TITLE_LENGTH допустима, +1 ні', () => {
  const max = 'a'.repeat(MAX_TITLE_LENGTH);
  assert.equal(validateTitle(max), max);
  assert.throws(() => validateTitle(max + 'a'), VALIDATION);
});

test('validateTitle: пробіли по краях обрізаються, а довжина рахується після обрізання', () => {
  assert.equal(validateTitle('  abc  '), 'abc');
  const max = 'a'.repeat(MAX_TITLE_LENGTH);
  assert.equal(validateTitle(` ${max} `), max);
  assert.throws(() => validateTitle(` ${max}a `), VALIDATION);
});

test('validateTitle: пробіли всередині зберігаються', () => {
  assert.equal(validateTitle('купити хліб'), 'купити хліб');
});

test('parseDate: дата без часу трактується як UTC', () => {
  assert.equal(parseDate('2026-06-05', 'deadline').toISOString(), '2026-06-05T00:00:00.000Z');
});

test('parseDate: дата-час із часовим поясом', () => {
  assert.equal(
    parseDate('2026-06-05T10:00:00Z', 'deadline').toISOString(),
    '2026-06-05T10:00:00.000Z',
  );
  assert.equal(
    parseDate('2026-06-05T10:00Z', 'deadline').toISOString(),
    '2026-06-05T10:00:00.000Z',
  );
  assert.equal(
    parseDate('2026-06-05T10:00:00.123Z', 'deadline').toISOString(),
    '2026-06-05T10:00:00.123Z',
  );
});

test('parseDate: зсув часового поясу враховується', () => {
  assert.equal(
    parseDate('2026-06-05T10:00:00+02:00', 'deadline').toISOString(),
    '2026-06-05T08:00:00.000Z',
  );
  assert.equal(
    parseDate('2026-06-05T10:00:00-03:30', 'deadline').toISOString(),
    '2026-06-05T13:30:00.000Z',
  );
});

test('parseDate: повертає значення типу Date', () => {
  assert.ok(parseDate('2026-06-05', 'deadline') instanceof Date);
});

test('parseDate: відхиляє значення, що не є рядком', () => {
  for (const value of [123, null, undefined, new Date(), {}]) {
    assert.throws(() => parseDate(value, 'deadline'), VALIDATION, `значення: ${String(value)}`);
  }
});

test('parseDate: відхиляє формат, що не відповідає ISO 8601', () => {
  for (const value of [
    '2026-06-05T10:00:00',
    '2026-6-5',
    '05.06.2026',
    '2026-06-05 10:00:00Z',
    '',
    'tomorrow',
  ]) {
    assert.throws(() => parseDate(value, 'deadline'), VALIDATION, `значення: ${value}`);
  }
});

test('parseDate: відхиляє значення, які відповідають шаблону, але не є датою', () => {
  for (const value of [
    '2026-13-01',
    '2026-00-10',
    '2026-06-00',
    '2026-06-05T25:00:00Z',
    '2026-06-05T10:60:00Z',
  ]) {
    assert.throws(() => parseDate(value, 'deadline'), VALIDATION, `значення: ${value}`);
  }
});

test('parseDate: повідомлення містить назву поля', () => {
  assert.throws(() => parseDate('x', 'deadline'), { message: 'deadline must be an ISO 8601 date' });
  assert.throws(() => parseDate('2026-13-01', 'due_before'), {
    message: 'due_before must be an ISO 8601 date',
  });
});

test('validateEnum: повертає допустиме значення без змін', () => {
  for (const status of STATUSES) {
    assert.equal(validateEnum(status, STATUSES, 'status'), status);
  }
  for (const priority of PRIORITIES) {
    assert.equal(validateEnum(priority, PRIORITIES, 'priority'), priority);
  }
});

test('validateEnum: відхиляє недопустимі значення', () => {
  for (const value of ['TODO', 'Done', 'tod', '', ' todo', 'high', undefined, null, 1]) {
    assert.throws(
      () => validateEnum(value, STATUSES, 'status'),
      VALIDATION,
      `значення: ${String(value)}`,
    );
  }
});

test('validateEnum: повідомлення містить поле й перелік допустимих значень', () => {
  assert.throws(() => validateEnum('x', STATUSES, 'status'), {
    message: 'status must be one of: todo, in_progress, done',
  });
  assert.throws(() => validateEnum('x', PRIORITIES, 'priority'), {
    message: 'priority must be one of: low, medium, high',
  });
});

test('requireObject: undefined дає порожній обʼєкт', () => {
  assert.deepEqual(requireObject(undefined), {});
});

test('requireObject: повертає той самий обʼєкт', () => {
  const empty = {};
  const filled = { a: 1 };
  assert.equal(requireObject(empty), empty);
  assert.equal(requireObject(filled), filled);
});

test('requireObject: відхиляє null, масиви та примітиви', () => {
  rejects(requireObject, [null, [], [1], 'text', 5, true, () => {}]);
});

test('requireObject: повідомлення про помилку', () => {
  assert.throws(() => requireObject(null), { message: 'request body must be a JSON object' });
});

test('validateDescription: приймає рядки, зокрема порожній', () => {
  assert.equal(validateDescription('текст'), 'текст');
  assert.equal(validateDescription(''), '');
});

test('validateDescription: відхиляє не рядки', () => {
  rejects(validateDescription, [null, undefined, 123, {}, []]);
});

test('parseDate: формат перевіряється на всьому рядку, масив з рядком не підходить', () => {
  rejects(
    (value) => parseDate(value, 'deadline'),
    ['abc2026-06-05', '2026-06-05abc', ['2026-06-05']],
  );
});

test('повідомлення валідації називають поле', () => {
  assert.throws(() => validateTitle('   '), /title must be 1-255 characters/);
  assert.throws(() => validateDescription(5), /description must be a string/);
});
