const { SESSION_COOKIE } = require('./session-cookie');
const { setContextValue } = require('../shared/context');

function createAuthenticate({ service }) {
  return async (req, res, next) => {
    const { userId } = await service.authenticate(req.cookies?.[SESSION_COOKIE]);
    setContextValue('userId', userId);
    next();
  };
}

module.exports = { createAuthenticate };
