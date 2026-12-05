const test = require('node:test');
const assert = require('node:assert/strict');
const { createMemoryTasksRepository } = require('../../src/tasks/repository.memory');

function setup() {
  let current = new Date('2026-06-01T12:00:00Z');
  const repo = createMemoryTasksRepository({ now: () => current });
  const tick = (ms = 1000) => {
    current = new Date(current.getTime() + ms);
  };
  return { repo, tick };
}

test('нове завдання отримує значення за замовчуванням', async () => {
  const { repo } = setup();

  const task = await repo.insert(1, { title: 'A' });

  assert.equal(task.status, 'todo');
  assert.equal(task.priority, 'medium');
  assert.equal(task.description, null);
  assert.equal(task.deadline, null);
});

test('користувач не бачить, не змінює й не видаляє чужі завдання', async () => {
  const { repo } = setup();
  const task = await repo.insert(1, { title: 'A' });

  assert.equal(await repo.findById(2, task.id), null);
  assert.equal(await repo.update(2, task.id, { title: 'B' }), null);
  assert.equal(await repo.updateStatus(2, task.id, 'done'), null);
  assert.equal(await repo.remove(2, task.id), false);
  assert.deepEqual(await repo.list(2), []);
  assert.equal((await repo.findById(1, task.id)).title, 'A');
});

test('список повертає найновіші завдання першими', async () => {
  const { repo, tick } = setup();
  await repo.insert(1, { title: 'first' });
  tick();
  await repo.insert(1, { title: 'second' });

  const titles = (await repo.list(1)).map((task) => task.title);

  assert.deepEqual(titles, ['second', 'first']);
});

test('фільтри діють разом, а завдання без дедлайну не потрапляють у due_before', async () => {
  const { repo } = setup();
  await repo.insert(1, {
    title: 'Write report',
    priority: 'high',
    deadline: new Date('2026-06-10T00:00:00Z'),
  });
  await repo.insert(1, { title: 'Buy milk', priority: 'low' });
  await repo.insert(1, {
    title: 'Send REPORT',
    priority: 'low',
    deadline: new Date('2026-07-01T00:00:00Z'),
  });
  const titles = async (filters) => (await repo.list(1, filters)).map((task) => task.title).sort();

  assert.deepEqual(await titles({ q: 'report' }), ['Send REPORT', 'Write report']);
  assert.deepEqual(await titles({ priority: 'low' }), ['Buy milk', 'Send REPORT']);
  assert.deepEqual(await titles({ dueBefore: new Date('2026-06-30T00:00:00Z') }), ['Write report']);
  assert.deepEqual(await titles({ q: 'report', priority: 'low' }), ['Send REPORT']);
  assert.deepEqual(await titles({ status: 'done' }), []);
});

test('часткове оновлення зберігає інші поля й змінює updatedAt', async () => {
  const { repo, tick } = setup();
  const task = await repo.insert(1, { title: 'A', description: 'text' });
  tick();

  const updated = await repo.update(1, task.id, { title: 'B' });

  assert.equal(updated.title, 'B');
  assert.equal(updated.description, 'text');
  assert.ok(updated.updatedAt > task.updatedAt);
  assert.deepEqual(updated.createdAt, task.createdAt);
});

test('зміна статусу оновлює updatedAt, а видалення повертає true лише один раз', async () => {
  const { repo, tick } = setup();
  const task = await repo.insert(1, { title: 'A' });
  tick();

  const changed = await repo.updateStatus(1, task.id, 'done');
  assert.equal(changed.status, 'done');
  assert.ok(changed.updatedAt > task.updatedAt);

  assert.equal(await repo.remove(1, task.id), true);
  assert.equal(await repo.remove(1, task.id), false);
  assert.equal(await repo.findById(1, task.id), null);
});
