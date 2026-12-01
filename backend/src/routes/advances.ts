import type { Request, Response } from 'express';
import { pool } from '../db.js';
import { requireRecord, readString, readInt, readEnum, readDate, readMonth, requireRow, HttpError } from '../validate.js';
import type { Advance, AdvanceStatus } from '../types.js';

export async function listAdvances(_req: Request, res: Response): Promise<void> {
  const { rows } = await pool.query<Advance>(
    `SELECT id, employee_id AS "employeeId", date::text, amount, note, status, installments,
            recovery_start_month AS "recoveryStartMonth", recovered,
            created_at AS "createdAt", updated_at AS "updatedAt"
       FROM advances
      ORDER BY created_at DESC`,
  );
  res.json(rows);
}

export async function getAdvance(req: Request, res: Response): Promise<void> {
  const { rows } = await pool.query<Advance>(
    `SELECT id, employee_id AS "employeeId", date::text, amount, note, status, installments,
            recovery_start_month AS "recoveryStartMonth", recovered,
            created_at AS "createdAt", updated_at AS "updatedAt"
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

  const { rows } = await pool.query<Advance>(
    `INSERT INTO advances (id, employee_id, date, amount, note, status, installments, recovery_start_month, recovered, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, $9, $10)
     RETURNING id, employee_id AS "employeeId", date::text, amount, note, status, installments,
               recovery_start_month AS "recoveryStartMonth", recovered,
               created_at AS "createdAt", updated_at AS "updatedAt"`,
    [id, employeeId, date, amount, note, status, installments, recoveryStartMonth, now, now],
  );
  res.status(201).json(requireRow(rows, 'Advance'));
}

export async function updateAdvance(req: Request, res: Response): Promise<void> {
  const id = req.params['id'] as string;
  const existing = requireRow(
    (
      await pool.query<Advance>(
        `SELECT id, employee_id AS "employeeId", date::text, amount, note, status, installments,
                recovery_start_month AS "recoveryStartMonth", recovered,
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM advances WHERE id = $1`,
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

  // Validate amount >= recovered if amount is being updated
  if (amount < existing.recovered) {
    throw new HttpError(400, `Amount cannot be less than already recovered amount (${existing.recovered})`);
  }

  // Auto-sync status with recovery: if recovered = amount, mark as deducted; if amount > recovered, revert to approved
  let finalStatus = status;
  if (recovered >= amount) {
    finalStatus = 'deducted';
  } else if (finalStatus === 'deducted' && recovered < amount) {
    finalStatus = 'approved';
  }

  const { rows } = await pool.query<Advance>(
    `UPDATE advances
        SET amount = COALESCE($2, amount), date = COALESCE($3, date), status = $4,
            installments = COALESCE($5, installments), recovery_start_month = COALESCE($6, recovery_start_month),
            recovered = COALESCE($7, recovered), note = COALESCE($8, note), updated_at = now()
      WHERE id = $1
      RETURNING id, employee_id AS "employeeId", date::text, amount, note, status, installments,
                recovery_start_month AS "recoveryStartMonth", recovered,
                created_at AS "createdAt", updated_at AS "updatedAt"`,
    [id, body.amount ?? null, body.date ?? null, finalStatus, installments, recoveryStartMonth, recovered, note],
  );
  res.json(requireRow(rows, 'Advance'));
}

export async function deleteAdvance(req: Request, res: Response): Promise<void> {
  const id = req.params['id'] as string;

  // Fetch existing advance
  const existing = requireRow(
    (
      await pool.query<Advance>(
        `SELECT id, employee_id AS "employeeId", date::text, amount, note, status, installments,
                recovery_start_month AS "recoveryStartMonth", recovered,
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM advances WHERE id = $1`,
        [id],
      )
    ).rows,
    'Advance',
  );

  // Only allow deletion of pending requests (audit trail)
  if (existing.status !== 'pending') {
    throw new HttpError(409, 'Only pending advance requests can be deleted. Approved, deducted, and rejected records are retained for audit history.');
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
      RETURNING id, employee_id AS "employeeId", date::text, amount, note, status, installments,
                recovery_start_month AS "recoveryStartMonth", recovered,
                created_at AS "createdAt", updated_at AS "updatedAt"`,
    [id, recovered, status],
  );
  res.json(requireRow(rows, 'Advance'));
}
