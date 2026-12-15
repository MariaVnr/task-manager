import { TasksValidationError } from './errors.ts';
import type { TaskPriority, TaskStatus } from './types.ts';

export const STATUSES: readonly TaskStatus[] = ['todo', 'in_progress', 'done'];
export const PRIORITIES: readonly TaskPriority[] = ['low', 'medium', 'high'];
export const MAX_TITLE_LENGTH = 255;
export const MAX_ID = 2147483647;
export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 200;

const ISO_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-](\d{2}):(\d{2})))?$/;

export function requireObject(value: unknown): Record<string, unknown> {
  if (value === undefined) {
    return {};
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TasksValidationError('request body must be a JSON object');
  }
  return value as Record<string, unknown>;
}

export function parseId(value: unknown): number {
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new TasksValidationError('id must be a positive integer');
  }
  const text = String(value);
  if (!/^[1-9]\d*$/.test(text) || Number(text) > MAX_ID) {
    throw new TasksValidationError('id must be a positive integer');
  }
  return Number(text);
}

function existsInCalendar(match: RegExpExecArray): boolean {
  const [year, month, day, hour, minute, second, offsetHour, offsetMinute] = match
    .slice(1)
    .map((part) => Number(part ?? 0)) as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const calendarDay = new Date(Date.UTC(year, month - 1, day));
  return (
    calendarDay.getUTCMonth() === month - 1 &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 59 &&
    offsetHour <= 23 &&
    offsetMinute <= 59
  );
}

export function parseDate(value: unknown, field: string): Date {
  const match = typeof value === 'string' ? ISO_PATTERN.exec(value) : null;
  if (!match || !existsInCalendar(match)) {
    throw new TasksValidationError(`${field} must be an ISO 8601 date`);
  }
  return new Date(value as string);
}

export function validateTitle(value: unknown): string {
  if (typeof value !== 'string') {
    throw new TasksValidationError('title is required');
  }
  const title = value.trim();
  const length = Array.from(title).length;
  if (length === 0 || length > MAX_TITLE_LENGTH) {
    throw new TasksValidationError(`title must be 1-${MAX_TITLE_LENGTH} characters`);
  }
  return title;
}

export function validateDescription(value: unknown): string {
  if (typeof value !== 'string') {
    throw new TasksValidationError('description must be a string');
  }
  return value;
}

export function validateEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string,
): T {
  if (!allowed.includes(value as T)) {
    throw new TasksValidationError(`${field} must be one of: ${allowed.join(', ')}`);
  }
  return value as T;
}

export function parseIntParam(value: unknown, field: string, min: number, max: number): number {
  if (
    typeof value !== 'string' ||
    !/^\d+$/.test(value) ||
    Number(value) < min ||
    Number(value) > max
  ) {
    throw new TasksValidationError(`${field} must be an integer from ${min} to ${max}`);
  }
  return Number(value);
}
