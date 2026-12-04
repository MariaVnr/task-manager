const { createAuthService } = require('./service');
const { createAuthRouter } = require('./routes');
const { createAuthenticate } = require('./middleware');
const { createMemoryAuthRepository } = require('./repository.memory');
const { createPgAuthRepository } = require('./repository.pg');

function createAuthModule({ authRepo, cookieOptions }) {
  const service = createAuthService({ authRepo });
  return {
    router: createAuthRouter({ service, cookieOptions }),
    authenticate: createAuthenticate({ service }),
  };
}

module.exports = { createAuthModule, createMemoryAuthRepository };
module.exports = { createAuthModule, createMemoryAuthRepository, createPgAuthRepository };
