function createMemoryTasksRepository({ now = () => new Date() } = {}) {
  const tasks = new Map();
  let nextId = 1;

  const copy = (task) => ({ ...task });

  function findOwned(userId, id) {
    const task = tasks.get(id);
    return task && task.userId === userId ? task : null;
  }

  return {
    async insert(userId, { title, description, priority, deadline }) {
      const timestamp = now();
      const task = {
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

    async list(userId, { q, status, priority, dueBefore } = {}) {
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
        .sort((a, b) => b.createdAt - a.createdAt || b.id - a.id)
        .map(copy);
    },

    async findById(userId, id) {
      const task = findOwned(userId, id);
      return task ? copy(task) : null;
    },

    async update(userId, id, changes) {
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

    async updateStatus(userId, id, status) {
      const task = findOwned(userId, id);
      if (!task) {
        return null;
      }
      task.status = status;
      task.updatedAt = now();
      return copy(task);
    },

    async remove(userId, id) {
      return findOwned(userId, id) ? tasks.delete(id) : false;
    },
  };
}

module.exports = { createMemoryTasksRepository };
