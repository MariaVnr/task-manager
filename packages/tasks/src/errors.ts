export class TasksValidationError extends Error {
  readonly code = 'VALIDATION_ERROR';

  constructor(message = 'Invalid data') {
    super(message);
    this.name = 'TasksValidationError';
  }
}

export class TaskNotFoundError extends Error {
  readonly code = 'NOT_FOUND';

  constructor(message = 'Task not found') {
    super(message);
    this.name = 'TaskNotFoundError';
  }
}
