import type { Request, Response } from 'express';
import { pool } from '../db.js';
import { requireRecord, readString, readInt, readEnum, readDate, readMonth, requireRow, HttpError } from '../validate.js';
import type { Advance, AdvanceStatus } from '../types.js';

const ADVANCE_SELECT = `id, employee_id AS "employeeId", date::text, amount, note, status, installments,
            recovery_start_month AS "recoveryStartMonth", recovered, over_cap AS "overCap",
            created_at AS "createdAt", updated_at AS "updatedAt"`;

export async function listAdvances(_req: Request, res: Response): Promise<void> {
  const { rows } = await pool.query<Advance>(
    `SELECT ${ADVANCE_SELECT}
       FROM advances
      ORDER BY created_at DESC`,
  );
  res.json(rows);
}

export async function getAdvance(req: Request, res: Response): Promise<void> {
  const { rows } = await pool.query<Advance>(
    `SELECT ${ADVANCE_SELECT}
       FROM advances
      WHERE id = $1`,
    [req.params['id']],
  );
  res.json(requireRow(rows, 'Advance'));
}

export async function createAdvance(req: Request, res: Response): Promise<void> {
  const body = requireRecord(req.body);
  const id = `adv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const employeeId = readString(body, 'employeeId');
  const date = readDate(body, 'date');
  const amount = readInt(body, 'amount', undefined, { min: 1 });
  const note = readString(body, 'note', '', true);
  const status = readEnum<AdvanceStatus>(body, 'status', ['pending', 'approved', 'deducted', 'rejected'], 'pending');
  const installments = readInt(body, 'installments', 1, { min: 1 });
  const recoveryStartMonth = readMonth(body, 'recoveryStartMonth');
  const now = new Date().toISOString();

  // Fetch the employee's base salary and joining date
  const { rows: empRows } = await pool.query<{ base_salary: number; joining_date: string }>(
    `SELECT base_salary, joining_date::text AS joining_date
       FROM employees
      WHERE id = $1`,
    [employeeId],
  );
  const employee = empRows[0];
  if (employee === undefined) throw new HttpError(404, 'Employee not found');

  // Logical advance date checks
  if (date < employee.joining_date) {
    throw new HttpError(400, `Advance date (${date}) must be on or after the employee's joining date (${employee.joining_date})`);
  }
  if (recoveryStartMonth < date.slice(0, 7)) {
    throw new HttpError(400, 'Recovery start month must be on or after the month of the advance date');
  }

  // Salary cap enforcement
  const { rows: settingsRows } = await pool.query<{ max_advance_percent: number }>(
    `SELECT max_advance_percent FROM settings WHERE id = 1`,
  );
  const maxAdvancePercent = settingsRows[0]?.max_advance_percent ?? 100;

  const { rows: balanceRows } = await pool.query<{ total: string }>(
    `SELECT COALESCE(SUM(GREATEST(amount - recovered, 0)), 0) AS total
       FROM advances
      WHERE employee_id = $1
        AND status IN ('pending', 'approved')`,
    [employeeId],
  );
  const existingActiveBalance = Number(balanceRows[0]?.total ?? 0);

  const capAmount = Math.floor((employee.base_salary * maxAdvancePercent) / 100);
  const isOverCap = existingActiveBalance + amount > capAmount;

  let finalStatus = status;
  let overCap = false;
  if (isOverCap) {
    if (note.trim() === '') {
      throw new HttpError(400, 'A reason/note is required when an advance exceeds the configured salary cap');
    }
    overCap = true;
    finalStatus = 'pending';
  }

  const { rows } = await pool.query<Advance>(
    `INSERT INTO advances (id, employee_id, date, amount, note, status, installments, recovery_start_month, recovered, over_cap, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, $9, $10, $11)
     RETURNING ${ADVANCE_SELECT}`,
    [id, employeeId, date, amount, note, finalStatus, installments, recoveryStartMonth, overCap, now, now],
  );
  res.status(201).json(requireRow(rows, 'Advance'));
}

export async function updateAdvance(req: Request, res: Response): Promise<void> {
  const id = req.params['id'] as string;
  const existing = requireRow(
    (
      await pool.query<Advance>(
        `SELECT ${ADVANCE_SELECT}
           FROM advances
          WHERE id = $1`,
        [id],
      )
    ).rows,
    'Advance',
  );

  const body = requireRecord(req.body);

  // Check if recovery has started
  const hasRecoveryStarted = existing.recovered > 0;

  // Block edits to amount/date/installments after recovery has started
  if (hasRecoveryStarted && (body.amount !== undefined || body.date !== undefined || body.installments !== undefined)) {
    throw new HttpError(409, 'Cannot update amount, date, or installments after recovery has started');
  }

  const status = readEnum<AdvanceStatus>(body, 'status', ['pending', 'approved', 'deducted', 'rejected'], existing.status);
  const amount = body.amount !== undefined ? readInt(body, 'amount', undefined, { min: 1 }) : existing.amount;
  const installments = readInt(body, 'installments', existing.installments, { min: 1 });
  const recoveryStartMonth = readMonth(body, 'recoveryStartMonth', existing.recoveryStartMonth);
  const recovered = readInt(body, 'recovered', existing.recovered, { min: 0 });
  const note = readString(body, 'note', existing.note, true);

  // Resolve the effective date (may be unchanged)
  let finalDate = existing.date;
  if (body.date !== undefined) {
    finalDate = readDate(body, 'date');
  }

  // Validate employee for date/cap checks
  const { rows: empRows } = await pool.query<{ base_salary: number; joining_date: string }>(
    `SELECT base_salary, joining_date::text AS joining_date
       FROM employees
      WHERE id = $1`,
    [existing.employeeId],
  );
  const employee = empRows[0];
  if (employee === undefined) throw new HttpError(404, 'Employee not found');

  // Logical advance date checks (when date or recovery month is being set)
  if (body.date !== undefined && finalDate < employee.joining_date) {
    throw new HttpError(400, `Advance date (${finalDate}) must be on or after the employee's joining date (${employee.joining_date})`);
  }
  if (body.recoveryStartMonth !== undefined && recoveryStartMonth < finalDate.slice(0, 7)) {
    throw new HttpError(400, 'Recovery start month must be on or after the month of the advance date');
  }

  // Validate amount >= recovered if amount is being updated
  if (amount < existing.recovered) {
    throw new HttpError(400, `Amount cannot be less than already recovered amount (${existing.recovered})`);
  }

  // Salary cap enforcement whenever the amount is actually changed
  let overCap = existing.overCap;
  let forcePendingForOverCap = false;
  if (body.amount !== undefined && amount !== existing.amount) {
    const { rows: settingsRows } = await pool.query<{ max_advance_percent: number }>(
      `SELECT max_advance_percent FROM settings WHERE id = 1`,
    );
    const maxAdvancePercent = settingsRows[0]?.max_advance_percent ?? 100;

    const { rows: balanceRows } = await pool.query<{ total: string }>(
      `SELECT COALESCE(SUM(GREATEST(amount - recovered, 0)), 0) AS total
         FROM advances
        WHERE employee_id = $1
          AND status IN ('pending', 'approved')
          AND id <> $2`,
      [existing.employeeId, id],
    );
    const existingActiveBalance = Number(balanceRows[0]?.total ?? 0);

    const capAmount = Math.floor((employee.base_salary * maxAdvancePercent) / 100);
    const isOverCap = existingActiveBalance + amount > capAmount;

    if (isOverCap) {
      if (note.trim() === '') {
        throw new HttpError(400, 'A reason/note is required when an advance exceeds the configured salary cap');
      }
      overCap = true;
      forcePendingForOverCap = true;
    } else {
      overCap = false;
    }
  }

  // Auto-sync status with recovery: if recovered = amount, mark as deducted; if amount > recovered, revert to approved
  let finalStatus = forcePendingForOverCap ? 'pending' : status;
  if (recovered >= amount) {
    finalStatus = 'deducted';
  } else if (finalStatus === 'deducted' && recovered < amount) {
    finalStatus = 'approved';
  }

  const { rows } = await pool.query<Advance>(
    `UPDATE advances
        SET amount = COALESCE($2, amount), date = COALESCE($3, date), status = $4,
            installments = COALESCE($5, installments), recovery_start_month = COALESCE($6, recovery_start_month),
            recovered = COALESCE($7, recovered), note = COALESCE($8, note), over_cap = $9, updated_at = now()
      WHERE id = $1
      RETURNING ${ADVANCE_SELECT}`,
    [id, body.amount ?? null, body.date ?? null, finalStatus, installments, recoveryStartMonth, recovered, note, overCap],
  );
  res.json(requireRow(rows, 'Advance'));
}

export async function deleteAdvance(req: Request, res: Response): Promise<void> {
  const id = req.params['id'] as string;

  // Fetch existing advance
  const existing = requireRow(
    (
      await pool.query<Advance>(
        `SELECT ${ADVANCE_SELECT}
           FROM advances
          WHERE id = $1`,
        [id],
      )
    ).rows,
    'Advance',
  );

  // Allow deleting any advance that has not had payroll recovery applied yet
  if (existing.recovered > 0) {
    throw new HttpError(409, 'Cannot delete an advance that already has payroll recovery recorded. Unlock the finalized payroll month first.');
  }

  await pool.query('DELETE FROM advances WHERE id = $1', [id]);
  res.status(204).send();
}

export async function updateAdvanceRecovery(req: Request, res: Response): Promise<void> {
  const id = req.params['id'];
  const body = requireRecord(req.body);
  const recovered = readInt(body, 'recovered', undefined, { min: 0 });
  const status = readEnum<AdvanceStatus>(body, 'status', ['pending', 'approved', 'deducted', 'rejected'], undefined);

  const { rows } = await pool.query<Advance>(
    `UPDATE advances
        SET recovered = $2, status = $3, updated_at = now()
      WHERE id = $1
      RETURNING ${ADVANCE_SELECT}`,
    [id, recovered, status],
  );
  res.json(requireRow(rows, 'Advance'));
}
