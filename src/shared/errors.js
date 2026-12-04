class AppError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = this.constructor.name;
    this.status = status;
    this.code = code;
  }
}

class ValidationError extends AppError {
  constructor(message = 'Invalid data') {
    super(400, 'VALIDATION_ERROR', message);
  }
}

class Unauthorized extends AppError {
  constructor(message = 'Unauthorized') {
    super(401, 'UNAUTHORIZED', message);
  }
}

class NotFound extends AppError {
  constructor(message = 'Not found') {
    super(404, 'NOT_FOUND', message);
  }
}

class Conflict extends AppError {
  constructor(code = 'CONFLICT', message = 'Conflict') {
    super(409, code, message);
  }
}

class ServiceUnavailable extends AppError {
  constructor(message = 'Database unavailable') {
    super(503, 'DATABASE_UNAVAILABLE', message);
  }
}

module.exports = {
  AppError,
  ValidationError,
  Unauthorized,
  NotFound,
  Conflict,
  ServiceUnavailable,
};
