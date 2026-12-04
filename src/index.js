const { createApp } = require('./app');
const { createAuthModule, createMemoryAuthRepository, createPgAuthRepository } = require('./auth');
const {
  createTasksModule,
  createMemoryTasksRepository,
  createPgTasksRepository,
} = require('./tasks');

function createApplication({ db, cookieOptions, log } = {}) {
  const authRepo = db ? createPgAuthRepository({ db }) : createMemoryAuthRepository();
  const tasksRepo = db ? createPgTasksRepository({ db }) : createMemoryTasksRepository();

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
