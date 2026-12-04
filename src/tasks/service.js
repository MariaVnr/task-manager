const { ValidationError, NotFound } = require('../shared/errors');
const { requireUserId } = require('../shared/context');

const STATUSES = ['todo', 'in_progress', 'done'];
const PRIORITIES = ['low', 'medium', 'high'];
const MAX_TITLE_LENGTH = 255;
const MAX_ID = 2147483647;
const ISO_PATTERN = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/;

function requireObject(value) {
  if (value === undefined) {
    return {};
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError('request body must be a JSON object');
  }
  return value;
}

function parseId(value) {
  const text = String(value);
  if (!/^[1-9]\d*$/.test(text) || Number(text) > MAX_ID) {
    throw new ValidationError('id must be a positive integer');
  }
  return Number(text);
}

function parseDate(value, field) {
  if (typeof value !== 'string' || !ISO_PATTERN.test(value)) {
    throw new ValidationError(`${field} must be an ISO 8601 date`);
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new ValidationError(`${field} must be an ISO 8601 date`);
  }
  return date;
}

function validateTitle(value) {
  if (typeof value !== 'string') {
    throw new ValidationError('title is required');
  }
  const title = value.trim();
  if (title.length === 0 || title.length > MAX_TITLE_LENGTH) {
    throw new ValidationError(`title must be 1-${MAX_TITLE_LENGTH} characters`);
  }
  return title;
}

function validateDescription(value) {
  if (typeof value !== 'string') {
    throw new ValidationError('description must be a string');
  }
  return value;
}

function validateEnum(value, allowed, field) {
  if (!allowed.includes(value)) {
    throw new ValidationError(`${field} must be one of: ${allowed.join(', ')}`);
  }
  return value;
}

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
