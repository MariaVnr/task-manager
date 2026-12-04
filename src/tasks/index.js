const { createTasksService } = require('./service');
const { createTasksRouter } = require('./routes');
const { createMemoryTasksRepository } = require('./repository.memory');
const { createPgTasksRepository } = require('./repository.pg');

function createTasksModule({ tasksRepo, authenticate }) {
  const service = createTasksService({ tasksRepo });
  return { router: createTasksRouter({ tasks: service, authenticate }) };
}

module.exports = { createTasksModule, createMemoryTasksRepository };
module.exports = { createTasksModule, createMemoryTasksRepository, createPgTasksRepository };
