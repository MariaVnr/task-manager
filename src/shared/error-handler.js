const { AppError, ValidationError } = require('./errors');
const { getContext } = require('./context');
const { logger } = require('./logger');

function toAppError(err) {
  if (err instanceof AppError) {
    return err;
  }
  if (err && err.type === 'entity.parse.failed') {
    return new ValidationError('Invalid JSON');
  }
  return null;
}

function createErrorHandler(log = logger) {
  return (err, req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }

    const appError = toAppError(err);
    const status = appError ? appError.status : 500;
    const code = appError ? appError.code : 'INTERNAL_ERROR';
    const message = appError ? appError.message : 'Internal server error';

    if (status >= 500) {
      log.error('request failed', { status, code, error: err?.message, stack: err?.stack });
    } else {
      log.info('request failed', { status, code, error: err?.message });
    }

    res.status(status).json({ error: { code, message, requestId: getContext().requestId } });
  };
}

module.exports = { createErrorHandler };
