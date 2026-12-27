// Request validation. Every reader takes an optional fallback so the same code
// serves create (fallback = default or none) and partial update (fallback = current value).
// No type assertions: values are narrowed with runtime checks.

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

const bad = (message: string) => new HttpError(400, message);

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function requireRecord(value: unknown, what = 'request body'): Record<string, unknown> {
  if (!isRecord(value)) throw bad(`${what} must be a JSON object`);
  return value;
}

export function requireArray(value: unknown, what = 'array'): unknown[] {
  if (!Array.isArray(value)) throw bad(`${what} must be an array`);
  return value;
}

/** First row or 404. */
export function requireRow<T>(rows: readonly T[], what: string): T {
  const row = rows[0];
  if (row === undefined) throw new HttpError(404, `${what} not found`);
  return row;
}

export function readString(
  o: Record<string, unknown>,
  key: string,
  fallback?: string,
  allowEmpty = false,
): string {
  const v = o[key];
  if (v === undefined) {
    if (fallback === undefined) throw bad(`${key} is required`);
    return fallback;
  }
  if (typeof v !== 'string') throw bad(`${key} must be a string`);
  const trimmed = v.trim();
  if (!allowEmpty && trimmed === '') throw bad(`${key} must not be empty`);
  return trimmed;
}

/** Optional text: absent keeps the fallback, null or blank clears it. */
export function readNullableString(
  o: Record<string, unknown>,
  key: string,
  fallback: string | null = null,
): string | null {
  const v = o[key];
  if (v === undefined) return fallback;
  if (v === null) return null;
  if (typeof v !== 'string') throw bad(`${key} must be a string or null`);
  return v.trim() === '' ? null : v.trim();
}

export function readNullableTimestamp(
  o: Record<string, unknown>,
  key: string,
  fallback: string | null,
): string | null {
  const v = o[key];
  if (v === undefined) return fallback;
  if (v === null) return null;
  if (typeof v !== 'string' || Number.isNaN(Date.parse(v))) {
    throw bad(`${key} must be an ISO timestamp or null`);
  }
  return v;
}

export function readInt(
  o: Record<string, unknown>,
  key: string,
  fallback: number | undefined,
  range: { min: number; max?: number },
): number {
  const v = o[key];
  if (v === undefined) {
    if (fallback === undefined) throw bad(`${key} is required`);
    return fallback;
  }
  if (typeof v !== 'number' || !Number.isSafeInteger(v)) throw bad(`${key} must be an integer`);
  if (v < range.min || (range.max !== undefined && v > range.max)) {
    throw bad(`${key} must be ${range.max === undefined ? `>= ${range.min}` : `between ${range.min} and ${range.max}`}`);
  }
  return v;
}

/** Optional integer: absent keeps the fallback, null clears it. */
export function readNullableInt(
  o: Record<string, unknown>,
  key: string,
  fallback: number | null,
  range: { min: number; max?: number },
): number | null {
  const v = o[key];
  if (v === undefined) return fallback;
  if (v === null) return null;
  return readInt(o, key, undefined, range);
}

export function readBool(o: Record<string, unknown>, key: string): boolean {
  const v = o[key];
  if (typeof v !== 'boolean') throw bad(`${key} must be a boolean`);
  return v;
}

export function readEnum<T extends string>(
  o: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
  fallback?: T,
): T {
  const v = o[key];
  if (v === undefined) {
    if (fallback === undefined) throw bad(`${key} is required`);
    return fallback;
  }
  const match = allowed.find((a) => a === v);
  if (match === undefined) throw bad(`${key} must be one of: ${allowed.join(', ')}`);
  return match;
}

export const DATE_LIMIT_PAST_YEARS = 100;
export const DATE_LIMIT_FUTURE_YEARS = 1;

/**
 * Accepted range for every date/month input: no more than 100 years before today and no more
 * than 1 year after it. "Today" is the server's UTC date, so the range is widened by one day on
 * each side to avoid rejecting clients ahead of or behind UTC (e.g. UTC+5:45) right at the edge.
 */
export function dateBounds(now: Date = new Date()): { min: string; max: string } {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const d = now.getUTCDate();
  return {
    min: new Date(Date.UTC(y - DATE_LIMIT_PAST_YEARS, m, d - 1)).toISOString().slice(0, 10),
    max: new Date(Date.UTC(y + DATE_LIMIT_FUTURE_YEARS, m, d + 1)).toISOString().slice(0, 10),
  };
}

const BOUNDS_HINT = `no more than ${DATE_LIMIT_PAST_YEARS} years in the past or ${DATE_LIMIT_FUTURE_YEARS} year in the future`;

export function parseDate(value: string, key = 'date'): string {
  const valid =
    /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
  if (!valid) throw bad(`${key} must be a valid YYYY-MM-DD date`);
  const { min, max } = dateBounds();
  if (value < min || value > max) {
    throw bad(`${key} must be between ${min} and ${max} (${BOUNDS_HINT})`);
  }
  return value;
}

export function parseMonth(value: string, key = 'month'): string {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) throw bad(`${key} must be YYYY-MM`);
  const { min, max } = dateBounds();
  const minMonth = min.slice(0, 7);
  const maxMonth = max.slice(0, 7);
  if (value < minMonth || value > maxMonth) {
    throw bad(`${key} must be between ${minMonth} and ${maxMonth} (${BOUNDS_HINT})`);
  }
  return value;
}

// An omitted key returns the stored fallback unchecked, so legacy rows that predate the
// bounds can still be edited (e.g. archived) without first fixing their dates.
export function readDate(o: Record<string, unknown>, key: string, fallback?: string): string {
  if (o[key] === undefined && fallback !== undefined) return fallback;
  return parseDate(readString(o, key, fallback), key);
}

export function readMonth(o: Record<string, unknown>, key: string, fallback?: string): string {
  if (o[key] === undefined && fallback !== undefined) return fallback;
  return parseMonth(readString(o, key, fallback), key);
}

export function parseIntParam(value: string, key = 'id'): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw bad(`${key} must be a positive integer`);
  return n;
}

/** Express query values may be string | string[] | object; accept a single string only. */
export function queryString(value: unknown, key: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw bad(`${key} must be a single string`);
  return value;
}
