import test from 'node:test';
import assert from 'node:assert/strict';
import { createTasksService, createMemoryTasksRepository } from '../src/index.ts';
import type { TasksRepository } from '../src/index.ts';

function createUserFake() {
  let current: number | null = null;
  const currentUserId = () => {
    if (current === null) {
      throw Object.assign(new Error('Unauthorized'), { code: 'UNAUTHORIZED' });
    }
    return current;
  };
  const as = <T>(userId: number, fn: () => T): T => {
    current = userId;
    try {
      return fn();
    } finally {
      current = null;
    }
  };
  return { currentUserId, as };
}

function setup() {
  const now = () => new Date('2026-06-01T12:00:00Z');
  const tasksRepo = createMemoryTasksRepository({ now });
  const user = createUserFake();
  const tasks = createTasksService({ tasksRepo, currentUserId: user.currentUserId, now });
  const asUser = user.as;
  return { tasks, asUser };
}

const VALIDATION = { code: 'VALIDATION_ERROR' };
const NOT_FOUND = { code: 'NOT_FOUND' };

test('без користувача в контексті будь-яка операція дає UNAUTHORIZED', async () => {
  const { tasks } = setup();

  await assert.rejects(tasks.create({ title: 'A' }), { code: 'UNAUTHORIZED' });
  await assert.rejects(tasks.list({}), { code: 'UNAUTHORIZED' });
  await assert.rejects(tasks.get(1), { code: 'UNAUTHORIZED' });
});

test('створення: значення за замовчуванням і обрізання пробілів у назві', async () => {
  const { tasks, asUser } = setup();

  const task = await asUser(1, () => tasks.create({ title: '  Report  ' }));

  assert.equal(task.title, 'Report');
  assert.equal(task.status, 'todo');
  assert.equal(task.priority, 'medium');
  assert.equal(task.userId, 1);
});

test('створення: дедлайн перетворюється на дату', async () => {
  const { tasks, asUser } = setup();

  const task = await asUser(1, () =>
    tasks.create({ title: 'A', priority: 'high', deadline: '2026-06-05T10:00:00Z' }),
  );

  assert.equal(task.priority, 'high');
  assert.equal(task.deadline?.toISOString(), '2026-06-05T10:00:00.000Z');
});

test('створення: некоректні дані відхиляються', async () => {
  const { tasks, asUser } = setup();
  const invalid = [
    undefined,
    null,
    [],
    {},
    { title: '' },
    { title: '   ' },
    { title: 123 },
    { title: 'x'.repeat(256) },
    { title: 'ok', description: 5 },
    { title: 'ok', priority: 'urgent' },
    { title: 'ok', deadline: 'tomorrow' },
    { title: 'ok', deadline: '2026-06-02T10:00:00' },
    { title: 'ok', deadline: '2026-05-31T10:00:00Z' },
  ];

  for (const input of invalid) {
    await assert.rejects(
      asUser(1, () => tasks.create(input)),
      VALIDATION,
      JSON.stringify(input),
    );
  }
});

test('список містить лише власні завдання і підтримує фільтри', async () => {
  const { tasks, asUser } = setup();
  await asUser(1, () => tasks.create({ title: 'Write report', priority: 'high' }));
  await asUser(1, () => tasks.create({ title: 'Buy milk' }));
  await asUser(2, () => tasks.create({ title: 'Report of someone else' }));

  const mine = await asUser(1, () => tasks.list({}));
  const reports = await asUser(1, () => tasks.list({ q: 'report' }));
  const high = await asUser(1, () => tasks.list({ priority: 'high' }));

  assert.equal(mine.length, 2);
  assert.deepEqual(
    reports.map((task) => task.title),
    ['Write report'],
  );
  assert.deepEqual(
    high.map((task) => task.title),
    ['Write report'],
  );
});

test('список: некоректні параметри фільтрації відхиляються', async () => {
  const { tasks, asUser } = setup();
  const invalid = [
    { status: 'archived' },
    { priority: 'urgent' },
    { due_before: 'soon' },
    { q: ['a', 'b'] },
    { status: ['todo', 'done'] },
  ];

  for (const query of invalid) {
    await assert.rejects(
      asUser(1, () => tasks.list(query)),
      VALIDATION,
      JSON.stringify(query),
    );
  }
});

test('перегляд: чуже або неіснуюче завдання дає NOT_FOUND', async () => {
  const { tasks, asUser } = setup();
  const task = await asUser(1, () => tasks.create({ title: 'A' }));

  assert.equal((await asUser(1, () => tasks.get(String(task.id)))).title, 'A');
  await assert.rejects(
    asUser(2, () => tasks.get(task.id)),
    NOT_FOUND,
  );
  await assert.rejects(
    asUser(1, () => tasks.get(999)),
    NOT_FOUND,
  );
});

test('некоректний id дає VALIDATION_ERROR, а не помилку БД', async () => {
  const { tasks, asUser } = setup();

  for (const id of ['abc', '0', '-1', '1.5', '2147483648', '', undefined]) {
    await assert.rejects(
      asUser(1, () => tasks.get(id)),
      VALIDATION,
      String(id),
    );
  }
});

test('редагування: часткове, без очищення полів, з дозволеним минулим дедлайном', async () => {
  const { tasks, asUser } = setup();
  const task = await asUser(1, () => tasks.create({ title: 'A', description: 'text' }));

  const updated = await asUser(1, () =>
    tasks.update(task.id, { priority: 'high', deadline: '2026-01-01T00:00:00Z' }),
  );

  assert.equal(updated.priority, 'high');
  assert.equal(updated.title, 'A');
  assert.equal(updated.description, 'text');

  for (const patch of [{}, { description: null }, { deadline: null }, { title: '' }, null]) {
    await assert.rejects(
      asUser(1, () => tasks.update(task.id, patch)),
      VALIDATION,
      JSON.stringify(patch),
    );
  }
});

test('редагування чужого завдання дає NOT_FOUND', async () => {
  const { tasks, asUser } = setup();
  const task = await asUser(1, () => tasks.create({ title: 'A' }));

  await assert.rejects(
    asUser(2, () => tasks.update(task.id, { title: 'B' })),
    NOT_FOUND,
  );
});

test('статус можна змінити на будь-який допустимий у будь-якому порядку', async () => {
  const { tasks, asUser } = setup();
  const task = await asUser(1, () => tasks.create({ title: 'A' }));

  const done = await asUser(1, () => tasks.setStatus(task.id, 'done'));
  const back = await asUser(1, () => tasks.setStatus(task.id, 'todo'));

  assert.equal(done.status, 'done');
  assert.equal(back.status, 'todo');
  await assert.rejects(
    asUser(1, () => tasks.setStatus(task.id, 'archived')),
    VALIDATION,
  );
  await assert.rejects(
    asUser(2, () => tasks.setStatus(task.id, 'done')),
    NOT_FOUND,
  );
});

test('видалення: завдання зникає зі списку, повторне видалення дає NOT_FOUND', async () => {
  const { tasks, asUser } = setup();
  const task = await asUser(1, () => tasks.create({ title: 'A' }));

  await assert.rejects(
    asUser(2, () => tasks.remove(task.id)),
    NOT_FOUND,
  );
  await asUser(1, () => tasks.remove(task.id));

  assert.deepEqual(await asUser(1, () => tasks.list({})), []);
  await assert.rejects(
    asUser(1, () => tasks.remove(task.id)),
    NOT_FOUND,
  );
});
