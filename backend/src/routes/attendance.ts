import type { Request, Response } from 'express';
import { pool, withTransaction } from '../db.js';
import {
  requireRecord,
  requireArray,
  readString,
  readEnum,
  readDate,
  readNullableString,
  requireRow,
  parseIntParam,
  parseMonth,
  queryString,
  HttpError,
} from '../validate.js';
import type { AttendanceRecord, AttendanceStatus } from '../types.js';

// Check if payroll month is finalized
async function isPayrollMonthFinalized(client: typeof pool, month: string): Promise<boolean> {
  const { rows } = await client.query<{ finalized: boolean }>(
    'SELECT finalized FROM payroll_months WHERE month = $1',
    [month],
  );
  return rows[0]?.finalized ?? false;
}

export async function listAttendance(req: Request, res: Response): Promise<void> {
  const month = queryString(req.query['month'], 'month');
  if (month) {
    parseMonth(month);
    const { rows } = await pool.query<AttendanceRecord>(
      `SELECT id, employee_id AS "employeeId", date::text, status, note, updated_at AS "updatedAt"
         FROM attendance
        WHERE date >= $1::date AND date < ($1::date + interval '1 month')
        ORDER BY date, employee_id`,
      [month + '-01'],
    );
    res.json(rows);
  } else {
    const { rows } = await pool.query<AttendanceRecord>(
      `SELECT id, employee_id AS "employeeId", date::text, status, note, updated_at AS "updatedAt"
         FROM attendance
        ORDER BY date DESC, employee_id
        LIMIT 1000`,
    );
    res.json(rows);
  }
}

export async function getAttendanceRecord(req: Request, res: Response): Promise<void> {
  const id = parseIntParam(req.params['id'] as string, 'id');
  const { rows } = await pool.query<AttendanceRecord>(
    `SELECT id, employee_id AS "employeeId", date::text, status, note, updated_at AS "updatedAt"
       FROM attendance
      WHERE id = $1`,
    [id],
  );
  res.json(requireRow(rows, 'Attendance record'));
}

export async function upsertAttendance(req: Request, res: Response): Promise<void> {
  const body = requireRecord(req.body);
  const employeeId = readString(body, 'employeeId');
  const date = readString(body, 'date');
  const status = readEnum<AttendanceStatus>(body, 'status', ['present', 'absent', 'half_day', 'paid_leave', 'holiday']);
  const note = readNullableString(body, 'note', null);

  // Check if payroll month is finalized
  const month = date.slice(0, 7);
  if (await isPayrollMonthFinalized(pool, month)) {
    throw new HttpError(409, 'Payroll for this month is finalized. Unlock payroll to edit attendance.');
  }

  const { rows } = await pool.query<AttendanceRecord>(
    `INSERT INTO attendance (employee_id, date, status, note, updated_at)
     VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (employee_id, date) DO UPDATE
        SET status = EXCLUDED.status, note = EXCLUDED.note, updated_at = now()
     RETURNING id, employee_id AS "employeeId", date::text, status, note, updated_at AS "updatedAt"`,
    [employeeId, date, status, note],
  );
  res.json(requireRow(rows, 'Attendance record'));
}

export async function bulkUpsertAttendance(req: Request, res: Response): Promise<void> {
  const body = requireRecord(req.body);
  const rawRecords = requireArray(body['records'], 'records');

  const today = new Date().toISOString().slice(0, 10);
  const ATTENDANCE_STATUSES: readonly AttendanceStatus[] = [
    'present',
    'absent',
    'half_day',
    'paid_leave',
    'holiday',
  ];

  const validated: Array<{
    employeeId: string;
    date: string;
    status: AttendanceStatus;
    note: string | null;
  }> = [];

  for (let i = 0; i < rawRecords.length; i++) {
    const item = rawRecords[i];
    const rec = requireRecord(item, `records[${i}]`);
    const employeeId = readString(rec, 'employeeId');
    const date = readDate(rec, 'date');
    if (date > today) {
      throw new HttpError(400, `records[${i}].date cannot be in the future`);
    }
    const status = readEnum<AttendanceStatus>(rec, 'status', ATTENDANCE_STATUSES);
    const note = readNullableString(rec, 'note', null);
    validated.push({ employeeId, date, status, note });
  }

  // Check if any payroll month is finalized (before transaction)
  const monthsToCheck = Array.from(new Set(validated.map(v => v.date.slice(0, 7))));
  for (const month of monthsToCheck) {
    if (await isPayrollMonthFinalized(pool, month)) {
      throw new HttpError(409, 'Payroll for this month is finalized. Unlock payroll to edit attendance.');
    }
  }

  const results = await withTransaction(async (client) => {
    const list: AttendanceRecord[] = [];
    for (const v of validated) {
      const { rows } = await client.query<AttendanceRecord>(
        `INSERT INTO attendance (employee_id, date, status, note, updated_at)
         VALUES ($1, $2, $3, $4, now())
         ON CONFLICT (employee_id, date) DO UPDATE
            SET status = EXCLUDED.status, note = EXCLUDED.note, updated_at = now()
         RETURNING id, employee_id AS "employeeId", date::text, status, note, updated_at AS "updatedAt"`,
        [v.employeeId, v.date, v.status, v.note],
      );
      if (rows[0]) list.push(rows[0]);
    }
    return list;
  });

  res.json(results);
}

export async function deleteAttendanceRecord(req: Request, res: Response): Promise<void> {
  const id = parseIntParam(req.params['id'] as string, 'id');
  const { rows } = await pool.query<{ date: string }>('SELECT date FROM attendance WHERE id = $1', [id]);
  if (rows[0]) {
    const month = rows[0].date.slice(0, 7);
    if (await isPayrollMonthFinalized(pool, month)) {
      throw new HttpError(409, 'Payroll for this month is finalized. Unlock payroll to edit attendance.');
    }
  }
  await pool.query('DELETE FROM attendance WHERE id = $1', [id]);
  res.status(204).send();
}

export async function getAttendanceByDate(req: Request, res: Response): Promise<void> {
  const date = queryString(req.query['date'], 'date');
  if (date) {
    const { rows } = await pool.query<AttendanceRecord>(
      `SELECT id, employee_id AS "employeeId", date::text, status, note, updated_at AS "updatedAt"
         FROM attendance
        WHERE date = $1
        ORDER BY employee_id`,
      [date],
    );
    res.json(rows);
  } else {
    res.status(400).json({ error: 'Missing date parameter' });
  }
}

export async function getAttendanceByEmployee(req: Request, res: Response): Promise<void> {
  const employeeId = req.params['employeeId'] as string;
  const month = queryString(req.query['month'], 'month');
  const query = month
    ? `SELECT id, employee_id AS "employeeId", date::text, status, note, updated_at AS "updatedAt"
         FROM attendance
        WHERE employee_id = $1 AND date >= $2::date AND date < ($2::date + interval '1 month')
        ORDER BY date`
    : `SELECT id, employee_id AS "employeeId", date::text, status, note, updated_at AS "updatedAt"
         FROM attendance
        WHERE employee_id = $1
        ORDER BY date DESC`;
  const { rows } = await pool.query<AttendanceRecord>(
    month ? query : `SELECT id, employee_id AS "employeeId", date::text, status, note, updated_at AS "updatedAt"
         FROM attendance
        WHERE employee_id = $1
        ORDER BY date DESC`,
    month ? [employeeId, month + '-01'] : [employeeId],
  );
  res.json(rows);
}
