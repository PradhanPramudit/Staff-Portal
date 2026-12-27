// Date utilities built on top of native Date + date-fns

import {
  format,
  parseISO,
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  getDaysInMonth,
  getDay,
  isBefore,
  isAfter,
  isSameDay,
  addMonths,
  subMonths,
  subDays,
} from 'date-fns';
import type { ISODate, MonthKey } from '../types';

export function todayISO(): ISODate {
  return format(new Date(), 'yyyy-MM-dd');
}

/**
 * Format a Date as YYYY-MM-DD in the LOCAL timezone.
 * Do not use `date.toISOString().slice(0, 10)` for local dates: in positive UTC
 * offsets (e.g. UTC+5:45) it shifts the date back by one day.
 */
export function toISODate(date: Date): ISODate {
  return format(date, 'yyyy-MM-dd');
}

export function currentMonthKey(): MonthKey {
  return format(new Date(), 'yyyy-MM');
}

export function formatDisplayDate(iso: ISODate): string {
  try {
    return format(parseISO(iso), 'dd MMM yyyy');
  } catch {
    return iso;
  }
}

export function formatShortDate(iso: ISODate): string {
  try {
    return format(parseISO(iso), 'dd MMM');
  } catch {
    return iso;
  }
}

export function formatDisplayMonth(month: MonthKey): string {
  try {
    const [year, m] = month.split('-').map(Number);
    const d = new Date(year, m - 1, 1);
    return format(d, 'MMMM yyyy');
  } catch {
    return month;
  }
}

export function getDaysInMonthKey(month: MonthKey): number {
  const [year, m] = month.split('-').map(Number);
  return getDaysInMonth(new Date(year, m - 1, 1));
}

export function getMonthInterval(month: MonthKey): { start: Date; end: Date; days: ISODate[] } {
  const [year, m] = month.split('-').map(Number);
  const start = startOfMonth(new Date(year, m - 1, 1));
  const end = endOfMonth(start);
  const days = eachDayOfInterval({ start, end }).map((d) => format(d, 'yyyy-MM-dd'));
  return { start, end, days };
}

/** `weeklyOffDay` is 0 (Sun)–6 (Sat); null means "no weekly off" and every day is a working day. */
export function isWeeklyOffDay(iso: ISODate, weeklyOffDay: number | null): boolean {
  if (weeklyOffDay === null) return false;
  const d = parseISO(iso);
  return getDay(d) === weeklyOffDay;
}

export const DATE_LIMIT_PAST_YEARS = 100;
export const DATE_LIMIT_FUTURE_YEARS = 1;

/**
 * Shared min/max bounds for every date input: no more than 100 years before today
 * and no more than 1 year after it. Mirrors backend/src/validate.ts dateBounds().
 */
export function dateBounds(now: Date = new Date()): { min: ISODate; max: ISODate } {
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  return {
    min: toISODate(new Date(y - DATE_LIMIT_PAST_YEARS, m, d)),
    max: toISODate(new Date(y + DATE_LIMIT_FUTURE_YEARS, m, d)),
  };
}

/** Shared min/max bounds for month inputs (YYYY-MM), matching dateBounds(). */
export function monthBounds(now: Date = new Date()): { min: MonthKey; max: MonthKey } {
  const { min, max } = dateBounds(now);
  return { min: min.slice(0, 7), max: max.slice(0, 7) };
}

export function prevMonthKey(month: MonthKey): MonthKey {
  const [year, m] = month.split('-').map(Number);
  const d = subMonths(new Date(year, m - 1, 1), 1);
  return format(d, 'yyyy-MM');
}

export function nextMonthKey(month: MonthKey): MonthKey {
  const [year, m] = month.split('-').map(Number);
  const d = addMonths(new Date(year, m - 1, 1), 1);
  return format(d, 'yyyy-MM');
}

export function compareISODates(a: ISODate, b: ISODate): number {
  return a.localeCompare(b);
}

export function isDateBefore(a: ISODate, b: ISODate): boolean {
  return isBefore(parseISO(a), parseISO(b));
}

export function isDateAfter(a: ISODate, b: ISODate): boolean {
  return isAfter(parseISO(a), parseISO(b));
}

export function isDateSame(a: ISODate, b: ISODate): boolean {
  return isSameDay(parseISO(a), parseISO(b));
}

export function subDaysISO(iso: ISODate, days: number): ISODate {
  return format(subDays(parseISO(iso), days), 'yyyy-MM-dd');
}
