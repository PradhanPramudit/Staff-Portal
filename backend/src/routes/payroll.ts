import type { Request, Response } from 'express';
import { pool, withTransaction } from '../db.js';
import { requireRecord, readString, readInt, readNullableString, readBool, requireRow, parseMonth, queryString, HttpError } from '../validate.js';
import { getOrgId } from '../middleware/auth.js';
import type { PayrollAdjustment, PayrollMonth, Advance } from '../types.js';

export async function listAdjustments(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const month = queryString(req.query['month'], 'month');
  if (month) {
    parseMonth(month);
    const { rows } = await pool.query<PayrollAdjustment>(
      `SELECT employee_id AS "employeeId", month, bonus, other_deductions AS "otherDeductions", note
         FROM payroll_adjustments
        WHERE organization_id = $1 AND month = $2
        ORDER BY employee_id`,
      [orgId, month],
    );
    res.json(rows);
  } else {
    const { rows } = await pool.query<PayrollAdjustment>(
      `SELECT employee_id AS "employeeId", month, bonus, other_deductions AS "otherDeductions", note
         FROM payroll_adjustments
        WHERE organization_id = $1
        ORDER BY month DESC, employee_id`,
      [orgId],
    );
    res.json(rows);
  }
}

export async function upsertAdjustment(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const body = requireRecord(req.body);
  const employeeId = readString(body, 'employeeId');
  const month = parseMonth(readString(body, 'month'));
  const bonus = readInt(body, 'bonus', 0, { min: 0 });
  const otherDeductions = readInt(body, 'otherDeductions', 0, { min: 0 });
  const note = readNullableString(body, 'note', null);

  // Verify employee belongs to this organization
  const { rows: empRows } = await pool.query<{ id: string }>(
    'SELECT id FROM employees WHERE id = $1 AND organization_id = $2',
    [employeeId, orgId],
  );
  if (empRows.length === 0) throw new HttpError(404, 'Employee not found');

  const { rows } = await pool.query<PayrollAdjustment>(
    `INSERT INTO payroll_adjustments (organization_id, employee_id, month, bonus, other_deductions, note)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (employee_id, month) DO UPDATE
        SET bonus = EXCLUDED.bonus, other_deductions = EXCLUDED.other_deductions, note = EXCLUDED.note
     RETURNING employee_id AS "employeeId", month, bonus, other_deductions AS "otherDeductions", note`,
    [orgId, employeeId, month, bonus, otherDeductions, note],
  );
  res.json(requireRow(rows, 'Payroll adjustment'));
}

export async function deleteAdjustment(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const employeeId = req.params['employeeId'] as string;
  const month = parseMonth(req.params['month'] as string);
  await pool.query(
    'DELETE FROM payroll_adjustments WHERE organization_id = $1 AND employee_id = $2 AND month = $3',
    [orgId, employeeId, month],
  );
  res.status(204).send();
}

export async function listPayrollMonths(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const { rows } = await pool.query<PayrollMonth>(
    `SELECT month, finalized, finalized_at AS "finalizedAt", finalized_by AS "finalizedBy", rows
       FROM payroll_months
      WHERE organization_id = $1
      ORDER BY month DESC`,
    [orgId],
  );
  res.json(rows);
}

export async function getPayrollMonth(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const month = parseMonth(req.params['month'] as string);
  const { rows } = await pool.query<PayrollMonth>(
    `SELECT month, finalized, finalized_at AS "finalizedAt", finalized_by AS "finalizedBy", rows
       FROM payroll_months
      WHERE organization_id = $1 AND month = $2`,
    [orgId, month],
  );
  res.json(requireRow(rows, 'Payroll month'));
}

export async function finalizePayrollMonth(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const actor = req.auth?.user.email ?? 'API';
  const month = parseMonth(req.params['month'] as string);
  const body = requireRecord(req.body);
  const finalized = readBool(body, 'finalized');
  const rows = body['rows'];

  const result = await withTransaction(async (client) => {
    const { rows: existing } = await client.query<PayrollMonth>(
      'SELECT month, finalized FROM payroll_months WHERE organization_id = $1 AND month = $2',
      [orgId, month],
    );
    if (existing[0] === undefined) {
      const { rows: inserted } = await client.query<PayrollMonth>(
        `INSERT INTO payroll_months (organization_id, month, finalized, finalized_at, finalized_by, rows)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING month, finalized, finalized_at AS "finalizedAt", finalized_by AS "finalizedBy", rows`,
        [orgId, month, finalized, finalized ? new Date().toISOString() : null, finalized ? actor : null, rows ? JSON.stringify(rows) : null],
      );
      return requireRow(inserted, 'Payroll month');
    } else {
      const { rows: updated } = await client.query<PayrollMonth>(
        `UPDATE payroll_months
            SET finalized = $3, finalized_at = $4, finalized_by = $5, rows = $6
          WHERE organization_id = $1 AND month = $2
          RETURNING month, finalized, finalized_at AS "finalizedAt", finalized_by AS "finalizedBy", rows`,
        [orgId, month, finalized, finalized ? new Date().toISOString() : null, finalized ? actor : null, rows ? JSON.stringify(rows) : null],
      );
      return requireRow(updated, 'Payroll month');
    }
  });
  res.json(result);
}

export async function updateAdvancesFromPayroll(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const body = requireRecord(req.body);
  const advances = body['advances'] as Array<{ id: string; recovered: number; status?: string }>;

  await withTransaction(async (client) => {
    for (const adv of advances) {
      await client.query<Advance>(
        `UPDATE advances
            SET recovered = $3, status = COALESCE($4, status), updated_at = now()
          WHERE id = $1 AND organization_id = $2`,
        [adv.id, orgId, adv.recovered, adv.status === 'deducted' ? 'deducted' : adv.status === 'approved' ? 'approved' : null],
      );
    }
  });
  res.status(200).json({ success: true });
}
