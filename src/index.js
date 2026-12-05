const { createApp } = require('./app');
const { createAuthModule, createMemoryAuthRepository, createPgAuthRepository } = require('./auth');
const {
  createTasksModule,
  createMemoryTasksRepository,
  createPgTasksRepository,
} = require('./tasks');
const { createSystemRouter } = require('./system/routes');

function createApplication({ db, cookieOptions, log, gitSha = 'unknown' } = {}) {
  const authRepo = db ? createPgAuthRepository({ db }) : createMemoryAuthRepository();
  const tasksRepo = db ? createPgTasksRepository({ db }) : createMemoryTasksRepository();

  const auth = createAuthModule({ authRepo, cookieOptions });
  const tasks = createTasksModule({ tasksRepo, authenticate: auth.authenticate });
  const checkDatabase = db ? () => db.query('SELECT 1') : async () => {};
  const system = createSystemRouter({ checkDatabase, gitSha });

  return createApp({
    log,
    routes: [
      { path: '/', router: system },
      { path: '/auth', router: auth.router },
      { path: '/tasks', router: tasks.router },
    ],
  });
}

module.exports = { createApplication };
