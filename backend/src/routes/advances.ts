import type { Request, Response } from 'express';
import { pool } from '../db.js';
import { requireRecord, readString, readInt, readEnum, readDate, readMonth, requireRow } from '../validate.js';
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
  const id = req.params['id'];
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
  const status = readEnum<AdvanceStatus>(body, 'status', ['pending', 'approved', 'deducted', 'rejected'], existing.status);
  const installments = readInt(body, 'installments', existing.installments, { min: 1 });
  const recoveryStartMonth = readMonth(body, 'recoveryStartMonth', existing.recoveryStartMonth);
  const recovered = readInt(body, 'recovered', existing.recovered, { min: 0 });
  const note = readString(body, 'note', existing.note, true);

  const { rows } = await pool.query<Advance>(
    `UPDATE advances
        SET status = $2, installments = $3, recovery_start_month = $4, recovered = $5, note = $6, updated_at = now()
      WHERE id = $1
      RETURNING id, employee_id AS "employeeId", date::text, amount, note, status, installments,
                recovery_start_month AS "recoveryStartMonth", recovered,
                created_at AS "createdAt", updated_at AS "updatedAt"`,
    [id, status, installments, recoveryStartMonth, recovered, note],
  );
  res.json(requireRow(rows, 'Advance'));
}

export async function deleteAdvance(req: Request, res: Response): Promise<void> {
  await pool.query('DELETE FROM advances WHERE id = $1', [req.params['id']]);
  res.status(204).send();
}
