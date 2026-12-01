const { createApp } = require('./app');
const { createAuthModule, createMemoryAuthRepository } = require('./auth');
const { createTasksModule, createMemoryTasksRepository } = require('./tasks');

function createApplication({ cookieOptions, log } = {}) {
  const authRepo = createMemoryAuthRepository();
  const tasksRepo = createMemoryTasksRepository();

  const auth = createAuthModule({ authRepo, cookieOptions });
  const tasks = createTasksModule({ tasksRepo, authenticate: auth.authenticate });

  return createApp({
    log,
    routes: [
      { path: '/auth', router: auth.router },
      { path: '/tasks', router: tasks.router },
    ],
  });
}

module.exports = { createApplication };
