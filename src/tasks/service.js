const { ValidationError, NotFound } = require('../shared/errors');
const { requireUserId } = require('../shared/context');

const {
  STATUSES,
  PRIORITIES,
  requireObject,
  parseId,
  parseDate,
  validateTitle,
  validateDescription,
  validateEnum,
} = require('./validation');

function createTasksService({ tasksRepo, now = () => new Date() }) {
  async function requireTask(userId, id) {
    const task = await tasksRepo.findById(userId, id);
    if (!task) {
      throw new NotFound('Task not found');
    }
    return task;
  }

  return {
    async create(input) {
      const userId = requireUserId();
      const body = requireObject(input);

      const title = validateTitle(body.title);
      const description =
        body.description === undefined || body.description === null
          ? null
          : validateDescription(body.description);
      const priority =
        body.priority === undefined
          ? undefined
          : validateEnum(body.priority, PRIORITIES, 'priority');

      let deadline = null;
      if (body.deadline !== undefined && body.deadline !== null) {
        deadline = parseDate(body.deadline, 'deadline');
        if (deadline < now()) {
          throw new ValidationError('deadline must not be in the past');
        }
      }

      return tasksRepo.insert(userId, { title, description, priority, deadline });
    },

    async list(query) {
      const userId = requireUserId();
      const params = query ?? {};
      const filters = {};

      if (params.q !== undefined) {
        if (typeof params.q !== 'string') {
          throw new ValidationError('q must be a string');
        }
        const text = params.q.trim();
        if (text.length > 0) {
          filters.q = text;
        }
      }
      if (params.status !== undefined) {
        filters.status = validateEnum(params.status, STATUSES, 'status');
      }
      if (params.priority !== undefined) {
        filters.priority = validateEnum(params.priority, PRIORITIES, 'priority');
      }
      if (params.due_before !== undefined) {
        filters.dueBefore = parseDate(params.due_before, 'due_before');
      }

      return tasksRepo.list(userId, filters);
    },

    async get(id) {
      const userId = requireUserId();
      return requireTask(userId, parseId(id));
    },

    async update(id, patch) {
      const userId = requireUserId();
      const taskId = parseId(id);
      const body = requireObject(patch);
      const changes = {};

      if (body.title !== undefined) {
        changes.title = validateTitle(body.title);
      }
      if (body.description !== undefined) {
        changes.description = validateDescription(body.description);
      }
      if (body.priority !== undefined) {
        changes.priority = validateEnum(body.priority, PRIORITIES, 'priority');
      }
      if (body.deadline !== undefined) {
        changes.deadline = parseDate(body.deadline, 'deadline');
      }
      if (Object.keys(changes).length === 0) {
        throw new ValidationError('no fields to update');
      }

      const task = await tasksRepo.update(userId, taskId, changes);
      if (!task) {
        throw new NotFound('Task not found');
      }
      return task;
    },

    async setStatus(id, status) {
      const userId = requireUserId();
      const taskId = parseId(id);
      const validStatus = validateEnum(status, STATUSES, 'status');

      const task = await tasksRepo.updateStatus(userId, taskId, validStatus);
      if (!task) {
        throw new NotFound('Task not found');
      }
      return task;
    },

    async remove(id) {
      const userId = requireUserId();
      const removed = await tasksRepo.remove(userId, parseId(id));
      if (!removed) {
        throw new NotFound('Task not found');
      }
    },
  };
}

module.exports = { createTasksService };
