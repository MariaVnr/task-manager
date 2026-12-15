import { TaskNotFoundError, TasksValidationError } from './errors.ts';
import type { Task, TaskChanges, TaskFilter, TasksDependencies, TasksService } from './types.ts';
import {
  PRIORITIES,
  STATUSES,
  parseDate,
  DEFAULT_LIMIT,
  MAX_ID,
  MAX_LIMIT,
  parseId,
  parseIntParam,
  requireObject,
  validateDescription,
  validateEnum,
  validateTitle,
} from './validation.ts';

export function createTasksService({
  tasksRepo,
  currentUserId,
  now = () => new Date(),
}: TasksDependencies): TasksService {
  async function requireTask(userId: number, id: number): Promise<Task> {
    const task = await tasksRepo.findById(userId, id);
    if (!task) {
      throw new TaskNotFoundError();
    }
    return task;
  }

  return {
    async create(input) {
      const userId = currentUserId();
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

      let deadline: Date | null = null;
      if (body.deadline !== undefined && body.deadline !== null) {
        deadline = parseDate(body.deadline, 'deadline');
        if (deadline < now()) {
          throw new TasksValidationError('deadline must not be in the past');
        }
      }

      return tasksRepo.insert(userId, { title, description, priority, deadline });
    },

    async list(query) {
      const userId = currentUserId();
      const params = (query ?? {}) as Record<string, unknown>;
      const filters: TaskFilter = {};

      if (params.q !== undefined) {
        if (typeof params.q !== 'string') {
          throw new TasksValidationError('q must be a string');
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

      filters.limit =
        params.limit === undefined
          ? DEFAULT_LIMIT
          : parseIntParam(params.limit, 'limit', 1, MAX_LIMIT);
      filters.offset =
        params.offset === undefined ? 0 : parseIntParam(params.offset, 'offset', 0, MAX_ID);

      return tasksRepo.list(userId, filters);
    },

    async get(id) {
      const userId = currentUserId();
      return requireTask(userId, parseId(id));
    },

    async update(id, patch) {
      const userId = currentUserId();
      const taskId = parseId(id);
      const body = requireObject(patch);
      const changes: TaskChanges = {};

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
        throw new TasksValidationError('no fields to update');
      }

      const task = await tasksRepo.update(userId, taskId, changes);
      if (!task) {
        throw new TaskNotFoundError();
      }
      return task;
    },

    async setStatus(id, status) {
      const userId = currentUserId();
      const taskId = parseId(id);
      const validStatus = validateEnum(status, STATUSES, 'status');

      const task = await tasksRepo.updateStatus(userId, taskId, validStatus);
      if (!task) {
        throw new TaskNotFoundError();
      }
      return task;
    },

    async remove(id) {
      const userId = currentUserId();
      const removed = await tasksRepo.remove(userId, parseId(id));
      if (!removed) {
        throw new TaskNotFoundError();
      }
    },
  };
}
