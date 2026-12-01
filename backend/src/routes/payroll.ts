import type { Request, Response } from 'express';
import { pool, withTransaction } from '../db.js';
import { requireRecord, readString, readInt, readNullableString, readBool, requireRow, parseMonth, queryString } from '../validate.js';
import type { PayrollAdjustment, PayrollMonth, Advance } from '../types.js';

export async function listAdjustments(req: Request, res: Response): Promise<void> {
  const month = queryString(req.query['month'], 'month');
  if (month) {
    parseMonth(month);
    const { rows } = await pool.query<PayrollAdjustment>(
      `SELECT employee_id AS "employeeId", month, bonus, other_deductions AS "otherDeductions", note
         FROM payroll_adjustments
        WHERE month = $1
        ORDER BY employee_id`,
      [month],
    );
    res.json(rows);
  } else {
    const { rows } = await pool.query<PayrollAdjustment>(
      `SELECT employee_id AS "employeeId", month, bonus, other_deductions AS "otherDeductions", note
         FROM payroll_adjustments
        ORDER BY month DESC, employee_id`,
    );
    res.json(rows);
  }
}

export async function upsertAdjustment(req: Request, res: Response): Promise<void> {
  const body = requireRecord(req.body);
  const employeeId = readString(body, 'employeeId');
  const month = parseMonth(readString(body, 'month'));
  const bonus = readInt(body, 'bonus', 0, { min: 0 });
  const otherDeductions = readInt(body, 'otherDeductions', 0, { min: 0 });
  const note = readNullableString(body, 'note', null);

  const { rows } = await pool.query<PayrollAdjustment>(
    `INSERT INTO payroll_adjustments (employee_id, month, bonus, other_deductions, note)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (employee_id, month) DO UPDATE
        SET bonus = EXCLUDED.bonus, other_deductions = EXCLUDED.other_deductions, note = EXCLUDED.note
     RETURNING employee_id AS "employeeId", month, bonus, other_deductions AS "otherDeductions", note`,
    [employeeId, month, bonus, otherDeductions, note],
  );
  res.json(requireRow(rows, 'Payroll adjustment'));
}

export async function deleteAdjustment(req: Request, res: Response): Promise<void> {
  const employeeId = req.params['employeeId'] as string;
  const month = parseMonth(req.params['month'] as string);
  await pool.query('DELETE FROM payroll_adjustments WHERE employee_id = $1 AND month = $2', [employeeId, month]);
  res.status(204).send();
}

export async function listPayrollMonths(_req: Request, res: Response): Promise<void> {
  const { rows } = await pool.query<PayrollMonth>(
    `SELECT month, finalized, finalized_at AS "finalizedAt", finalized_by AS "finalizedBy", rows
       FROM payroll_months
      ORDER BY month DESC`,
  );
  res.json(rows);
}

export async function getPayrollMonth(req: Request, res: Response): Promise<void> {
  const month = parseMonth(req.params['month'] as string);
  const { rows } = await pool.query<PayrollMonth>(
    `SELECT month, finalized, finalized_at AS "finalizedAt", finalized_by AS "finalizedBy", rows
       FROM payroll_months
      WHERE month = $1`,
    [month],
  );
  res.json(requireRow(rows, 'Payroll month'));
}

export async function finalizePayrollMonth(req: Request, res: Response): Promise<void> {
  const month = parseMonth(req.params['month'] as string);
  const body = requireRecord(req.body);
  const finalized = readBool(body, 'finalized');
  const rows = body['rows']; // JSONB snapshot of computed rows

  const result = await withTransaction(async (client) => {
    const { rows: existing } = await client.query<PayrollMonth>(
      'SELECT month, finalized FROM payroll_months WHERE month = $1',
      [month],
    );
    if (existing[0] === undefined) {
      const { rows: inserted } = await client.query<PayrollMonth>(
        `INSERT INTO payroll_months (month, finalized, finalized_at, finalized_by, rows)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING month, finalized, finalized_at AS "finalizedAt", finalized_by AS "finalizedBy", rows`,
        [month, finalized, finalized ? new Date().toISOString() : null, finalized ? 'API' : null, rows ? JSON.stringify(rows) : null],
      );
      return requireRow(inserted, 'Payroll month');
    } else {
      const { rows: updated } = await client.query<PayrollMonth>(
        `UPDATE payroll_months
            SET finalized = $2, finalized_at = $3, finalized_by = $4, rows = $5
          WHERE month = $1
          RETURNING month, finalized, finalized_at AS "finalizedAt", finalized_by AS "finalizedBy", rows`,
        [month, finalized, finalized ? new Date().toISOString() : null, finalized ? 'API' : null, rows ? JSON.stringify(rows) : null],
      );
      return requireRow(updated, 'Payroll month');
    }
  });
  res.json(result);
}

export async function updateAdvancesFromPayroll(req: Request, res: Response): Promise<void> {
  const body = requireRecord(req.body);
  const advances = body['advances'] as Array<{ id: string; recovered: number; status?: string }>;

  await withTransaction(async (client) => {
    for (const adv of advances) {
      await client.query<Advance>(
        `UPDATE advances
            SET recovered = $2, status = COALESCE($3, status), updated_at = now()
          WHERE id = $1`,
        [adv.id, adv.recovered, adv.status === 'deducted' ? 'deducted' : adv.status === 'approved' ? 'approved' : null],
      );
    }
  });
  res.status(200).json({ success: true });
}
