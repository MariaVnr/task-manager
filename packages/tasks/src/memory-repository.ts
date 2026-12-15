import type {
  NewTask,
  Task,
  TaskChanges,
  TaskFilter,
  TasksRepository,
  TaskStatus,
} from './types.ts';

export function createMemoryTasksRepository({
  now = () => new Date(),
}: { now?: () => Date } = {}): TasksRepository {
  const tasks = new Map<number, Task>();
  let nextId = 1;

  const copy = (task: Task): Task => ({ ...task });

  function findOwned(userId: number, id: number): Task | null {
    const task = tasks.get(id);
    return task && task.userId === userId ? task : null;
  }

  return {
    async insert(userId: number, { title, description, priority, deadline }: NewTask) {
      const timestamp = now();
      const task: Task = {
        id: nextId++,
        userId,
        title,
        description: description ?? null,
        status: 'todo',
        priority: priority ?? 'medium',
        deadline: deadline ?? null,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      tasks.set(task.id, task);
      return copy(task);
    },

    async list(
      userId: number,
      { q, status, priority, dueBefore, limit, offset = 0 }: TaskFilter = {},
    ) {
      const needle = q === undefined ? undefined : q.toLowerCase();
      return [...tasks.values()]
        .filter((task) => task.userId === userId)
        .filter((task) => needle === undefined || task.title.toLowerCase().includes(needle))
        .filter((task) => status === undefined || task.status === status)
        .filter((task) => priority === undefined || task.priority === priority)
        .filter(
          (task) =>
            dueBefore === undefined || (task.deadline !== null && task.deadline <= dueBefore),
        )
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id)
        .slice(offset, limit === undefined ? undefined : offset + limit)
        .map(copy);
    },

    async findById(userId: number, id: number) {
      const task = findOwned(userId, id);
      return task ? copy(task) : null;
    },

    async update(userId: number, id: number, changes: TaskChanges) {
      const task = findOwned(userId, id);
      if (!task) {
        return null;
      }
      task.title = changes.title ?? task.title;
      task.description = changes.description ?? task.description;
      task.priority = changes.priority ?? task.priority;
      task.deadline = changes.deadline ?? task.deadline;
      task.updatedAt = now();
      return copy(task);
    },

    async updateStatus(userId: number, id: number, status: TaskStatus) {
      const task = findOwned(userId, id);
      if (!task) {
        return null;
      }
      task.status = status;
      task.updatedAt = now();
      return copy(task);
    },

    async remove(userId: number, id: number) {
      return findOwned(userId, id) ? tasks.delete(id) : false;
    },
  };
}
