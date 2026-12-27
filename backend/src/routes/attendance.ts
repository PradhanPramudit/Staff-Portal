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
import { getOrgId } from '../middleware/auth.js';
import type { AttendanceRecord, AttendanceStatus } from '../types.js';

// Check if payroll month is finalized for this organization
async function isPayrollMonthFinalized(client: typeof pool, orgId: string, month: string): Promise<boolean> {
  const { rows } = await client.query<{ finalized: boolean }>(
    'SELECT finalized FROM payroll_months WHERE organization_id = $1 AND month = $2',
    [orgId, month],
  );
  return rows[0]?.finalized ?? false;
}

function getDayOfWeekFromISO(dateStr: string): number {
  const [y = 0, m = 1, d = 1] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
}

async function getConfiguredWeeklyOff(orgId: string): Promise<number | null> {
  const { rows } = await pool.query<{ weekly_off: number | null }>(
    'SELECT weekly_off FROM settings WHERE organization_id = $1',
    [orgId],
  );
  return rows[0]?.weekly_off ?? null;
}

export async function listAttendance(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const month = queryString(req.query['month'], 'month');
  if (month) {
    parseMonth(month);
    const { rows } = await pool.query<AttendanceRecord>(
      `SELECT id, employee_id AS "employeeId", date::text, status, note, updated_at AS "updatedAt"
         FROM attendance
        WHERE organization_id = $1
          AND date >= $2::date AND date < ($2::date + interval '1 month')
        ORDER BY date, employee_id`,
      [orgId, month + '-01'],
    );
    res.json(rows);
  } else {
    const { rows } = await pool.query<AttendanceRecord>(
      `SELECT id, employee_id AS "employeeId", date::text, status, note, updated_at AS "updatedAt"
         FROM attendance
        WHERE organization_id = $1
        ORDER BY date DESC, employee_id
        LIMIT 1000`,
      [orgId],
    );
    res.json(rows);
  }
}

export async function getAttendanceRecord(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const id = parseIntParam(req.params['id'] as string, 'id');
  const { rows } = await pool.query<AttendanceRecord>(
    `SELECT id, employee_id AS "employeeId", date::text, status, note, updated_at AS "updatedAt"
       FROM attendance
      WHERE id = $1 AND organization_id = $2`,
    [id, orgId],
  );
  res.json(requireRow(rows, 'Attendance record'));
}

export async function upsertAttendance(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const body = requireRecord(req.body);
  const employeeId = readString(body, 'employeeId');
  const date = readDate(body, 'date');
  const status = readEnum<AttendanceStatus>(body, 'status', ['present', 'absent', 'half_day', 'paid_leave', 'holiday']);
  const note = readNullableString(body, 'note', null);

  // Reject weekly off day
  const weeklyOff = await getConfiguredWeeklyOff(orgId);
  if (weeklyOff !== null && getDayOfWeekFromISO(date) === weeklyOff) {
    throw new HttpError(400, `Attendance cannot be marked on a weekly off day (${date}).`);
  }

  // Verify employee belongs to this organization & reject dates before joining date
  const { rows: empRows } = await pool.query<{ joining_date: string }>(
    'SELECT joining_date::text AS joining_date FROM employees WHERE id = $1 AND organization_id = $2',
    [employeeId, orgId],
  );
  const employee = empRows[0];
  if (!employee) throw new HttpError(404, 'Employee not found');
  if (date < employee.joining_date) {
    throw new HttpError(
      400,
      `Cannot mark attendance on ${date} — before employee's joining date (${employee.joining_date}).`,
    );
  }

  // Check if payroll month is finalized
  const month = date.slice(0, 7);
  if (await isPayrollMonthFinalized(pool, orgId, month)) {
    throw new HttpError(409, 'Payroll for this month is finalized. Unlock payroll to edit attendance.');
  }

  const { rows } = await pool.query<AttendanceRecord>(
    `INSERT INTO attendance (organization_id, employee_id, date, status, note, updated_at)
     VALUES ($1, $2, $3, $4, $5, now())
     ON CONFLICT (employee_id, date) DO UPDATE
        SET status = EXCLUDED.status, note = EXCLUDED.note, updated_at = now()
     RETURNING id, employee_id AS "employeeId", date::text, status, note, updated_at AS "updatedAt"`,
    [orgId, employeeId, date, status, note],
  );
  res.json(requireRow(rows, 'Attendance record'));
}

export async function bulkUpsertAttendance(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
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

  // Reject weekly off days
  const weeklyOff = await getConfiguredWeeklyOff(orgId);
  if (weeklyOff !== null) {
    for (const v of validated) {
      if (getDayOfWeekFromISO(v.date) === weeklyOff) {
        throw new HttpError(400, `Attendance cannot be marked on a weekly off day (${v.date}).`);
      }
    }
  }

  // Verify every employee belongs to this organization & reject dates before joining date
  const empIds = Array.from(new Set(validated.map((v) => v.employeeId)));
  if (empIds.length > 0) {
    const { rows: empRows } = await pool.query<{ id: string; joining_date: string }>(
      'SELECT id, joining_date::text AS joining_date FROM employees WHERE organization_id = $1 AND id = ANY($2::text[])',
      [orgId, empIds],
    );
    const joiningMap = new Map(empRows.map((e) => [e.id, e.joining_date]));
    for (const v of validated) {
      const joiningDate = joiningMap.get(v.employeeId);
      if (!joiningDate) {
        throw new HttpError(404, `Employee ${v.employeeId} not found`);
      }
      if (v.date < joiningDate) {
        throw new HttpError(
          400,
          `Cannot mark attendance on ${v.date} — before employee's joining date (${joiningDate}).`,
        );
      }
    }
  }

  // Check if any payroll month is finalized (before transaction)
  const monthsToCheck = Array.from(new Set(validated.map((v) => v.date.slice(0, 7))));
  for (const month of monthsToCheck) {
    if (await isPayrollMonthFinalized(pool, orgId, month)) {
      throw new HttpError(409, 'Payroll for this month is finalized. Unlock payroll to edit attendance.');
    }
  }

  const results = await withTransaction(async (client) => {
    const list: AttendanceRecord[] = [];
    for (const v of validated) {
      const { rows } = await client.query<AttendanceRecord>(
        `INSERT INTO attendance (organization_id, employee_id, date, status, note, updated_at)
         VALUES ($1, $2, $3, $4, $5, now())
         ON CONFLICT (employee_id, date) DO UPDATE
            SET status = EXCLUDED.status, note = EXCLUDED.note, updated_at = now()
         RETURNING id, employee_id AS "employeeId", date::text, status, note, updated_at AS "updatedAt"`,
        [orgId, v.employeeId, v.date, v.status, v.note],
      );
      if (rows[0]) list.push(rows[0]);
    }
    return list;
  });

  res.json(results);
}

export async function deleteAttendanceRecord(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const id = parseIntParam(req.params['id'] as string, 'id');
  const { rows } = await pool.query<{ date: string }>(
    'SELECT date::text AS date FROM attendance WHERE id = $1 AND organization_id = $2',
    [id, orgId],
  );
  if (rows[0]) {
    const month = rows[0].date.slice(0, 7);
    if (await isPayrollMonthFinalized(pool, orgId, month)) {
      throw new HttpError(409, 'Payroll for this month is finalized. Unlock payroll to edit attendance.');
    }
  }
  await pool.query('DELETE FROM attendance WHERE id = $1 AND organization_id = $2', [id, orgId]);
  res.status(204).send();
}

export async function getAttendanceByDate(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const date = queryString(req.query['date'], 'date');
  if (date) {
    const { rows } = await pool.query<AttendanceRecord>(
      `SELECT id, employee_id AS "employeeId", date::text, status, note, updated_at AS "updatedAt"
         FROM attendance
        WHERE organization_id = $1 AND date = $2
        ORDER BY employee_id`,
      [orgId, date],
    );
    res.json(rows);
  } else {
    res.status(400).json({ error: 'Missing date parameter' });
  }
}

export async function getAttendanceByEmployee(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const employeeId = req.params['employeeId'] as string;
  const month = queryString(req.query['month'], 'month');
  if (month) {
    parseMonth(month);
    const { rows } = await pool.query<AttendanceRecord>(
      `SELECT id, employee_id AS "employeeId", date::text, status, note, updated_at AS "updatedAt"
         FROM attendance
        WHERE organization_id = $1 AND employee_id = $2
          AND date >= $3::date AND date < ($3::date + interval '1 month')
        ORDER BY date`,
      [orgId, employeeId, month + '-01'],
    );
    res.json(rows);
  } else {
    const { rows } = await pool.query<AttendanceRecord>(
      `SELECT id, employee_id AS "employeeId", date::text, status, note, updated_at AS "updatedAt"
         FROM attendance
        WHERE organization_id = $1 AND employee_id = $2
        ORDER BY date DESC`,
      [orgId, employeeId],
    );
    res.json(rows);
  }
}
