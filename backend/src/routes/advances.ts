import type { Request, Response } from 'express';
import { pool } from '../db.js';
import { requireRecord, readString, readInt, readEnum, readDate, readMonth, requireRow, HttpError } from '../validate.js';
import { getOrgId } from '../middleware/auth.js';
import type { Advance, AdvanceStatus } from '../types.js';

const ADVANCE_SELECT = `id, employee_id AS "employeeId", date::text, amount, note, status, installments,
            recovery_start_month AS "recoveryStartMonth", recovered, over_cap AS "overCap",
            created_at AS "createdAt", updated_at AS "updatedAt"`;

export async function listAdvances(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const { rows } = await pool.query<Advance>(
    `SELECT ${ADVANCE_SELECT}
       FROM advances
      WHERE organization_id = $1
      ORDER BY created_at DESC`,
    [orgId],
  );
  res.json(rows);
}

export async function getAdvance(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const { rows } = await pool.query<Advance>(
    `SELECT ${ADVANCE_SELECT}
       FROM advances
      WHERE id = $1 AND organization_id = $2`,
    [req.params['id'], orgId],
  );
  res.json(requireRow(rows, 'Advance'));
}

export async function createAdvance(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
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

  // Fetch the employee's base salary and joining date (scoped to org)
  const { rows: empRows } = await pool.query<{ base_salary: number; joining_date: string }>(
    `SELECT base_salary, joining_date::text AS joining_date
       FROM employees
      WHERE id = $1 AND organization_id = $2`,
    [employeeId, orgId],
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
    `SELECT max_advance_percent FROM settings WHERE organization_id = $1`,
    [orgId],
  );
  const maxAdvancePercent = settingsRows[0]?.max_advance_percent ?? 100;

  const { rows: balanceRows } = await pool.query<{ total: string }>(
    `SELECT COALESCE(SUM(GREATEST(amount - recovered, 0)), 0) AS total
       FROM advances
      WHERE organization_id = $1
        AND employee_id = $2
        AND status IN ('pending', 'approved')`,
    [orgId, employeeId],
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
    `INSERT INTO advances (id, organization_id, employee_id, date, amount, note, status, installments, recovery_start_month, recovered, over_cap, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0, $10, $11, $12)
     RETURNING ${ADVANCE_SELECT}`,
    [id, orgId, employeeId, date, amount, note, finalStatus, installments, recoveryStartMonth, overCap, now, now],
  );
  res.status(201).json(requireRow(rows, 'Advance'));
}

export async function updateAdvance(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const id = req.params['id'] as string;
  const existing = requireRow(
    (
      await pool.query<Advance>(
        `SELECT ${ADVANCE_SELECT}
           FROM advances
          WHERE id = $1 AND organization_id = $2`,
        [id, orgId],
      )
    ).rows,
    'Advance',
  );

  const body = requireRecord(req.body);

  const hasRecoveryStarted = existing.recovered > 0;
  if (hasRecoveryStarted && (body.amount !== undefined || body.date !== undefined || body.installments !== undefined)) {
    throw new HttpError(409, 'Cannot update amount, date, or installments after recovery has started');
  }

  const status = readEnum<AdvanceStatus>(body, 'status', ['pending', 'approved', 'deducted', 'rejected'], existing.status);
  const amount = body.amount !== undefined ? readInt(body, 'amount', undefined, { min: 1 }) : existing.amount;
  const installments = readInt(body, 'installments', existing.installments, { min: 1 });
  const recoveryStartMonth = readMonth(body, 'recoveryStartMonth', existing.recoveryStartMonth);
  const recovered = readInt(body, 'recovered', existing.recovered, { min: 0 });
  const note = readString(body, 'note', existing.note, true);

  let finalDate = existing.date;
  if (body.date !== undefined) {
    finalDate = readDate(body, 'date');
  }

  const { rows: empRows } = await pool.query<{ base_salary: number; joining_date: string }>(
    `SELECT base_salary, joining_date::text AS joining_date
       FROM employees
      WHERE id = $1 AND organization_id = $2`,
    [existing.employeeId, orgId],
  );
  const employee = empRows[0];
  if (employee === undefined) throw new HttpError(404, 'Employee not found');

  if (body.date !== undefined && finalDate < employee.joining_date) {
    throw new HttpError(400, `Advance date (${finalDate}) must be on or after the employee's joining date (${employee.joining_date})`);
  }
  if (body.recoveryStartMonth !== undefined && recoveryStartMonth < finalDate.slice(0, 7)) {
    throw new HttpError(400, 'Recovery start month must be on or after the month of the advance date');
  }

  if (amount < existing.recovered) {
    throw new HttpError(400, `Amount cannot be less than already recovered amount (${existing.recovered})`);
  }

  let overCap = existing.overCap;
  let forcePendingForOverCap = false;
  if (body.amount !== undefined && amount !== existing.amount) {
    const { rows: settingsRows } = await pool.query<{ max_advance_percent: number }>(
      `SELECT max_advance_percent FROM settings WHERE organization_id = $1`,
      [orgId],
    );
    const maxAdvancePercent = settingsRows[0]?.max_advance_percent ?? 100;

    const { rows: balanceRows } = await pool.query<{ total: string }>(
      `SELECT COALESCE(SUM(GREATEST(amount - recovered, 0)), 0) AS total
         FROM advances
        WHERE organization_id = $1
          AND employee_id = $2
          AND status IN ('pending', 'approved')
          AND id <> $3`,
      [orgId, existing.employeeId, id],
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

  let finalStatus = forcePendingForOverCap ? 'pending' : status;
  if (recovered >= amount) {
    finalStatus = 'deducted';
  } else if (finalStatus === 'deducted' && recovered < amount) {
    finalStatus = 'approved';
  }

  const { rows } = await pool.query<Advance>(
    `UPDATE advances
        SET amount = COALESCE($3, amount), date = COALESCE($4, date), status = $5,
            installments = COALESCE($6, installments), recovery_start_month = COALESCE($7, recovery_start_month),
            recovered = COALESCE($8, recovered), note = COALESCE($9, note), over_cap = $10, updated_at = now()
      WHERE id = $1 AND organization_id = $2
      RETURNING ${ADVANCE_SELECT}`,
    [id, orgId, body.amount ?? null, body.date ?? null, finalStatus, installments, recoveryStartMonth, recovered, note, overCap],
  );
  res.json(requireRow(rows, 'Advance'));
}

export async function deleteAdvance(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const id = req.params['id'] as string;

  const existing = requireRow(
    (
      await pool.query<Advance>(
        `SELECT ${ADVANCE_SELECT}
           FROM advances
          WHERE id = $1 AND organization_id = $2`,
        [id, orgId],
      )
    ).rows,
    'Advance',
  );

  if (existing.recovered > 0) {
    throw new HttpError(409, 'Cannot delete an advance that already has payroll recovery recorded. Unlock the finalized payroll month first.');
  }

  await pool.query('DELETE FROM advances WHERE id = $1 AND organization_id = $2', [id, orgId]);
  res.status(204).send();
}

export async function updateAdvanceRecovery(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const id = req.params['id'];
  const body = requireRecord(req.body);
  const recovered = readInt(body, 'recovered', undefined, { min: 0 });
  const status = readEnum<AdvanceStatus>(body, 'status', ['pending', 'approved', 'deducted', 'rejected'], undefined);

  const { rows } = await pool.query<Advance>(
    `UPDATE advances
        SET recovered = $3, status = $4, updated_at = now()
      WHERE id = $1 AND organization_id = $2
      RETURNING ${ADVANCE_SELECT}`,
    [id, orgId, recovered, status],
  );
  res.json(requireRow(rows, 'Advance'));
}
