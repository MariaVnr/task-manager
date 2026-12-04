const { ValidationError } = require('../shared/errors');

const STATUSES = ['todo', 'in_progress', 'done'];
const PRIORITIES = ['low', 'medium', 'high'];
const MAX_TITLE_LENGTH = 255;
const MAX_ID = 2147483647;
const ISO_PATTERN = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/;

function requireObject(value) {
  if (value === undefined) {
    return {};
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError('request body must be a JSON object');
  }
  return value;
}

function parseId(value) {
  const text = String(value);
  if (!/^[1-9]\d*$/.test(text) || Number(text) > MAX_ID) {
    throw new ValidationError('id must be a positive integer');
  }
  return Number(text);
}

function parseDate(value, field) {
  if (typeof value !== 'string' || !ISO_PATTERN.test(value)) {
    throw new ValidationError(`${field} must be an ISO 8601 date`);
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new ValidationError(`${field} must be an ISO 8601 date`);
  }
  return date;
}

function validateTitle(value) {
  if (typeof value !== 'string') {
    throw new ValidationError('title is required');
  }
  const title = value.trim();
  if (title.length === 0 || title.length > MAX_TITLE_LENGTH) {
    throw new ValidationError(`title must be 1-${MAX_TITLE_LENGTH} characters`);
  }
  return title;
}

function validateDescription(value) {
  if (typeof value !== 'string') {
    throw new ValidationError('description must be a string');
  }
  return value;
}

function validateEnum(value, allowed, field) {
  if (!allowed.includes(value)) {
    throw new ValidationError(`${field} must be one of: ${allowed.join(', ')}`);
  }
  return value;
}

module.exports = {
  STATUSES,
  PRIORITIES,
  MAX_TITLE_LENGTH,
  MAX_ID,
  requireObject,
  parseId,
  parseDate,
  validateTitle,
  validateDescription,
  validateEnum,
};
