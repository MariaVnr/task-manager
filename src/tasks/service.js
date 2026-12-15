const library = require('@task-manager/tasks');
const { ValidationError, NotFound } = require('../shared/errors');
const { requireUserId } = require('../shared/context');

function translateError(error) {
  if (error instanceof library.TasksValidationError) {
    return new ValidationError(error.message);
  }
  if (error instanceof library.TaskNotFoundError) {
    return new NotFound(error.message);
  }
  return error;
}

function createTasksService({ tasksRepo, now }) {
  const inner = library.createTasksService({
    tasksRepo,
    currentUserId: requireUserId,
    ...(now ? { now } : {}),
  });

  const wrapped = {};
  for (const name of Object.keys(inner)) {
    wrapped[name] = async (...args) => {
      try {
        return await inner[name](...args);
      } catch (error) {
        throw translateError(error);
      }
    };
  }
  return wrapped;
}

module.exports = { createTasksService };
