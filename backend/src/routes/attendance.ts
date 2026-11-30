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
  await pool.query('DELETE FROM attendance WHERE id = $1', [id]);
  res.status(204).send();
}
