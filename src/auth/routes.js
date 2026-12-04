const express = require('express');
const { SESSION_COOKIE } = require('./session-cookie');

function createAuthRouter({ service, cookieOptions = {} }) {
  const router = express.Router();
  const options = { httpOnly: true, sameSite: 'lax', path: '/', ...cookieOptions };

  router.post('/register', async (req, res) => {
    const user = await service.register(req.body ?? {});
    res.status(201).json(user);
  });

  router.post('/login', async (req, res) => {
    const { user, sessionId, expiresAt } = await service.login(req.body ?? {});
    res.cookie(SESSION_COOKIE, sessionId, { ...options, expires: expiresAt });
    res.status(200).json(user);
  });

  router.post('/logout', async (req, res) => {
    await service.logout(req.cookies?.[SESSION_COOKIE]);
    res.clearCookie(SESSION_COOKIE, options);
    res.status(204).end();
  });

  return router;
}

module.exports = { createAuthRouter };
