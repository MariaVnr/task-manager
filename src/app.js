const { randomUUID } = require('node:crypto');
const express = require('express');
const cookieParser = require('cookie-parser');
const { runWithContext, getContext } = require('./shared/context');
const { NotFound } = require('./shared/errors');
const { createErrorHandler } = require('./shared/error-handler');
const { logger } = require('./shared/logger');

function contextMiddleware(req, res, next) {
  const requestId = randomUUID();
  res.setHeader('X-Request-Id', requestId);
  runWithContext({ requestId }, next);
}

function requestLogMiddleware(log) {
  return (req, res, next) => {
    const startedAt = Date.now();
    const context = getContext();
    log.info('request started', { method: req.method, path: req.path });
    res.on('finish', () => {
      runWithContext(context, () => {
        log.info('request finished', {
          status: res.statusCode,
          durationMs: Date.now() - startedAt,
        });
      });
    });
    next();
  };
}

function createApp({ routes = [], log = logger } = {}) {
  const app = express();
  app.disable('x-powered-by');

  app.use(contextMiddleware);
  app.use(requestLogMiddleware(log));
  app.use(express.json());
  app.use(cookieParser());

  for (const { path, router } of routes) {
    app.use(path, router);
  }

  app.use((req, res, next) => next(new NotFound('Route not found')));
  app.use(createErrorHandler(log));

  return app;
}

module.exports = { createApp };
