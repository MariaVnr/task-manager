import test from 'node:test';
import assert from 'node:assert/strict';
import { createTasksService, createMemoryTasksRepository } from '../src/index.ts';
import type { TasksRepository } from '../src/index.ts';

const VALIDATION = { code: 'VALIDATION_ERROR' };
const NOW = new Date('2026-06-01T12:00:00Z');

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

function setup(options: { tasksRepo?: TasksRepository; useRealClock?: boolean } = {}) {
  const now = () => NOW;
  const tasksRepo = options.tasksRepo ?? createMemoryTasksRepository({ now });
  const user = createUserFake();
  const tasks = createTasksService({
    tasksRepo,
    currentUserId: user.currentUserId,
    ...(options.useRealClock ? {} : { now }),
  });
  const asUser = <T>(fn: () => T) => user.as(1, fn);
  return { tasks, asUser };
}

async function messageOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return (error as Error).message;
  }
  return '';
}

test('створення: null в description дає порожнє значення, а не помилку', async () => {
  const { tasks, asUser } = setup();

  const task = await asUser(() => tasks.create({ title: 'A', description: null, deadline: null }));

  assert.equal(task.description, null);
  assert.equal(task.deadline, null);
});

test('створення: дедлайн рівно зараз допускається, на мить раніше відхиляється', async () => {
  const { tasks, asUser } = setup();

  const task = await asUser(() => tasks.create({ title: 'A', deadline: '2026-06-01T12:00:00Z' }));
  assert.equal(task.deadline?.toISOString(), '2026-06-01T12:00:00.000Z');

  await assert.rejects(
    asUser(() => tasks.create({ title: 'B', deadline: '2026-06-01T11:59:59Z' })),
    VALIDATION,
  );
});

test('створення без підміненого годинника використовує поточний час', async () => {
  const { tasks, asUser } = setup({
    tasksRepo: createMemoryTasksRepository(),
    useRealClock: true,
  });

  await assert.rejects(
    asUser(() => tasks.create({ title: 'A', deadline: '2000-01-01' })),
    VALIDATION,
  );
  const future = await asUser(() => tasks.create({ title: 'B', deadline: '2999-01-01' }));
  assert.equal(future.deadline?.getUTCFullYear(), 2999);
});

test('список: параметр q обрізається, порожній q не стає фільтром', async () => {
  const received: unknown[] = [];
  const spyRepo = {
    list: async (_userId: number, filters: unknown) => {
      received.push(filters);
      return [];
    },
  } as unknown as TasksRepository;
  const { tasks, asUser } = setup({ tasksRepo: spyRepo });

  await asUser(() => tasks.list({ q: '  report ' }));
  await asUser(() => tasks.list({ q: '   ' }));
  await asUser(() => tasks.list({ q: '' }));

  assert.deepEqual(received, [
    { q: 'report', limit: 50, offset: 0 },
    { limit: 50, offset: 0 },
    { limit: 50, offset: 0 },
  ]);
});

test('редагування: окремо змінюються опис і дедлайн, решта полів лишається', async () => {
  const { tasks, asUser } = setup();
  const created = await asUser(() => tasks.create({ title: 'A', priority: 'high' }));

  const described = await asUser(() => tasks.update(created.id, { description: 'нотатка' }));
  assert.equal(described.description, 'нотатка');
  assert.equal(described.title, 'A');
  assert.equal(described.priority, 'high');

  const dated = await asUser(() => tasks.update(created.id, { deadline: '2026-07-01' }));
  assert.equal(dated.deadline?.toISOString(), '2026-07-01T00:00:00.000Z');
  assert.equal(dated.description, 'нотатка');
});

test('повідомлення про помилки називають поле, яке не пройшло перевірку', async () => {
  const { tasks, asUser } = setup();
  const created = await asUser(() => tasks.create({ title: 'A' }));
  const id = created.id;

  const cases: Array<[() => Promise<unknown>, RegExp]> = [
    [() => tasks.create({ title: 'A', priority: 'x' }), /priority/],
    [() => tasks.create({ title: 'A', deadline: '2020-01-01' }), /deadline.*past/],
    [() => tasks.create({ title: 'A', deadline: 'x' }), /deadline/],
    [() => tasks.list({ q: 5 }), /q must be a string/],
    [() => tasks.list({ status: 'x' }), /status/],
    [() => tasks.list({ priority: 'x' }), /priority/],
    [() => tasks.list({ due_before: 'x' }), /due_before/],
    [() => tasks.update(id, { priority: 'x' }), /priority/],
    [() => tasks.update(id, { deadline: 'x' }), /deadline/],
    [() => tasks.update(id, {}), /no fields/],
    [() => tasks.update(999, { title: 'B' }), /not found/i],
    [() => tasks.setStatus(id, 'x'), /status/],
    [() => tasks.setStatus(999, 'done'), /not found/i],
    [() => tasks.get(999), /not found/i],
    [() => tasks.remove(999), /not found/i],
  ];
  for (const [call, pattern] of cases) {
    assert.match(await messageOf(asUser(call)), pattern);
  }
});

test('список: без limit повертається не більше 50 завдань, limit і offset листають список', async () => {
  const { tasks, asUser } = setup();
  for (let index = 1; index <= 60; index += 1) {
    await asUser(() => tasks.create({ title: `Завдання ${index}` }));
  }

  const first = await asUser(() => tasks.list({}));
  const second = await asUser(() => tasks.list({ limit: '50', offset: '50' }));
  const small = await asUser(() => tasks.list({ limit: '1' }));

  assert.equal(first.length, 50);
  assert.equal(second.length, 10);
  assert.equal(small.length, 1);
  assert.equal(first[0]?.title, 'Завдання 60');
  assert.equal(second[9]?.title, 'Завдання 1');
});

test('список: межі limit (1..200) і offset (від 0)', async () => {
  const { tasks, asUser } = setup();
  await asUser(() => tasks.list({ limit: '200', offset: '0' }));

  const bad = [
    { limit: '0' },
    { limit: '201' },
    { limit: '-1' },
    { limit: 'abc' },
    { limit: '1.5' },
    { offset: '-1' },
    { offset: 'x' },
    { limit: ['5'] },
  ];
  for (const query of bad) {
    await assert.rejects(
      asUser(() => tasks.list(query)),
      { code: 'VALIDATION_ERROR' },
      JSON.stringify(query),
    );
  }
});

test('список: повідомлення називають параметр і допустимі межі', async () => {
  const { tasks, asUser } = setup();

  assert.match(
    await messageOf(asUser(() => tasks.list({ limit: '0' }))),
    /^limit must be an integer from 1 to 200$/,
  );
  assert.match(
    await messageOf(asUser(() => tasks.list({ offset: '-1' }))),
    /^offset must be an integer from 0 to 2147483647$/,
  );
});
