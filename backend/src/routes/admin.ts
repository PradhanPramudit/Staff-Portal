// Admin endpoints for organization-scoped data management (reset/import)
// Strictly isolated per organization_id — never affects other organizations.

import type { Request, Response } from 'express';
import { withTransaction } from '../db.js';
import { readString, readBool, readInt, readNullableInt, readEnum, readNullableString, HttpError } from '../validate.js';
import { getOrgId } from '../middleware/auth.js';
import type { Employee, AttendanceRecord, Advance, PayrollAdjustment, PayrollMonth, ActivityEntry } from '../types.js';

// ============================================================================
// RESET ORGANIZATION DATA
// ============================================================================

export async function resetDatabase(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const orgName = req.auth?.organization?.name ?? 'My Business';

  await withTransaction(async (client) => {
    await client.query('DELETE FROM payroll_months WHERE organization_id = $1', [orgId]);
    await client.query('DELETE FROM payroll_adjustments WHERE organization_id = $1', [orgId]);
    await client.query('DELETE FROM advances WHERE organization_id = $1', [orgId]);
    await client.query('DELETE FROM attendance WHERE organization_id = $1', [orgId]);
    await client.query('DELETE FROM employees WHERE organization_id = $1', [orgId]);
    await client.query('DELETE FROM activities WHERE organization_id = $1', [orgId]);
    await client.query(
      `UPDATE settings
          SET business_name = $2,
              currency_symbol = 'Rs.',
              number_format = 'indian',
              divisor_mode = '30',
              divisor_custom = 30,
              weekly_off = 6,
              theme = 'system',
              max_advance_percent = 100
        WHERE organization_id = $1`,
      [orgId, orgName],
    );
  });
  res.json({ success: true });
}

// ============================================================================
// IMPORT BACKUP (SCOPED TO CALLER'S ORGANIZATION)
// ============================================================================

interface RawBackupData {
  version: number;
  exportedAt: string;
  settings?: Record<string, unknown>;
  employees: unknown[];
  attendance: unknown[];
  advances: unknown[];
  adjustments: unknown[];
  payrollMonths: unknown[];
  activities?: unknown[];
}

export async function importBackup(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const maxEmployees = req.auth?.organization?.maxEmployees ?? null;
  const body = req.body as RawBackupData;

  if (body.version !== 1) throw new HttpError(400, 'Invalid backup version');
  if (!Array.isArray(body.employees)) throw new HttpError(400, 'employees must be an array');
  if (!Array.isArray(body.attendance)) throw new HttpError(400, 'attendance must be an array');
  if (!Array.isArray(body.advances)) throw new HttpError(400, 'advances must be an array');
  if (!Array.isArray(body.adjustments)) throw new HttpError(400, 'adjustments must be an array');
  if (!Array.isArray(body.payrollMonths)) throw new HttpError(400, 'payrollMonths must be an array');

  let activeImportCount = 0;
  for (const emp of body.employees) {
    const e = emp as Record<string, unknown>;
    readString(e, 'id', undefined, false);
    readString(e, 'fullName', undefined, false);
    readString(e, 'phone', undefined, true);
    readString(e, 'department', undefined, true);
    readString(e, 'role', undefined, true);
    readInt(e, 'baseSalary', undefined, { min: 0 });
    readString(e, 'joiningDate', undefined, false);
    readEnum(e, 'status', ['active', 'inactive'], 'active');
    const archivedAt = readNullableString(e, 'archivedAt');
    if (!archivedAt) activeImportCount++;
    readString(e, 'createdAt', undefined, false);
    readString(e, 'updatedAt', undefined, false);
  }

  if (maxEmployees !== null && activeImportCount > maxEmployees) {
    throw new HttpError(
      403,
      `Backup contains ${activeImportCount} active employees, which exceeds your plan limit of ${maxEmployees}.`,
    );
  }

  for (const att of body.attendance) {
    const a = att as Record<string, unknown>;
    readString(a, 'employeeId', undefined, false);
    readString(a, 'date', undefined, false);
    readEnum(a, 'status', ['present', 'absent', 'half_day', 'paid_leave', 'holiday'], 'present');
    readNullableString(a, 'note');
    readString(a, 'updatedAt', undefined, false);
  }

  for (const adv of body.advances) {
    const a = adv as Record<string, unknown>;
    readString(a, 'id', undefined, false);
    readString(a, 'employeeId', undefined, false);
    readString(a, 'date', undefined, false);
    readInt(a, 'amount', undefined, { min: 1 });
    readString(a, 'note', undefined, true);
    readEnum(a, 'status', ['pending', 'approved', 'deducted', 'rejected'], 'pending');
    readInt(a, 'installments', undefined, { min: 1 });
    readString(a, 'recoveryStartMonth', undefined, false);
    readInt(a, 'recovered', undefined, { min: 0 });
    readString(a, 'createdAt', undefined, false);
    readString(a, 'updatedAt', undefined, false);
  }

  for (const adj of body.adjustments) {
    const a = adj as Record<string, unknown>;
    readString(a, 'employeeId', undefined, false);
    readString(a, 'month', undefined, false);
    readInt(a, 'bonus', undefined, { min: 0 });
    readInt(a, 'otherDeductions', undefined, { min: 0 });
    readNullableString(a, 'note');
  }

  for (const pm of body.payrollMonths) {
    const p = pm as Record<string, unknown>;
    readString(p, 'month', undefined, false);
    readBool(p, 'finalized');
    readNullableString(p, 'finalizedAt');
    readNullableString(p, 'finalizedBy');
  }

  if (body.settings) {
    const s = body.settings;
    readString(s, 'businessName', undefined, false);
    readString(s, 'currencySymbol', undefined, false);
    readEnum(s, 'numberFormat', ['indian', 'international'], 'indian');
    if (typeof s.divisor !== 'object' || s.divisor === null || Array.isArray(s.divisor)) {
      throw new HttpError(400, 'divisor must be an object');
    }
    const divisor = s.divisor as Record<string, unknown>;
    readEnum(divisor, 'mode', ['30', 'month_days', 'custom'], '30');
    readInt(divisor, 'custom', undefined, { min: 1 });
    if (s.weeklyOff === undefined) throw new HttpError(400, 'weeklyOff is required');
    readNullableInt(s, 'weeklyOff', null, { min: 0, max: 6 });
    readEnum(s, 'theme', ['system', 'light', 'dark'], 'system');
    readInt(s, 'maxAdvancePercent', 100, { min: 1, max: 200 });
  }

  if (body.activities && Array.isArray(body.activities)) {
    for (const act of body.activities) {
      const a = act as Record<string, unknown>;
      readString(a, 'id', undefined, false);
      readString(a, 'at', undefined, false);
      readString(a, 'type', undefined, false);
      readString(a, 'message', undefined, false);
      if (a.meta !== undefined && a.meta !== null && typeof a.meta !== 'object') {
        throw new HttpError(400, 'activity meta must be an object');
      }
    }
  }

  await withTransaction(async (client) => {
    // Clear only this organization's data
    await client.query('DELETE FROM payroll_months WHERE organization_id = $1', [orgId]);
    await client.query('DELETE FROM payroll_adjustments WHERE organization_id = $1', [orgId]);
    await client.query('DELETE FROM advances WHERE organization_id = $1', [orgId]);
    await client.query('DELETE FROM attendance WHERE organization_id = $1', [orgId]);
    await client.query('DELETE FROM employees WHERE organization_id = $1', [orgId]);
    await client.query('DELETE FROM activities WHERE organization_id = $1', [orgId]);

    if (body.settings) {
      const s = body.settings as Record<string, unknown>;
      const divisor = s.divisor as Record<string, unknown>;
      await client.query(
        `UPDATE settings
            SET business_name = $2,
                currency_symbol = $3,
                number_format = $4,
                divisor_mode = $5,
                divisor_custom = $6,
                weekly_off = $7,
                theme = $8,
                max_advance_percent = $9
          WHERE organization_id = $1`,
        [
          orgId,
          s.businessName,
          s.currencySymbol,
          s.numberFormat,
          divisor.mode,
          divisor.custom,
          s.weeklyOff,
          s.theme,
          readInt(s, 'maxAdvancePercent', 100, { min: 1, max: 200 }),
        ],
      );
    }

    for (const emp of body.employees) {
      const e = emp as Employee;
      await client.query(
        `INSERT INTO employees (id, organization_id, full_name, phone, department, role, base_salary, joining_date, status, archived_at, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT (id) DO NOTHING`,
        [e.id, orgId, e.fullName, e.phone, e.department, e.role, e.baseSalary, e.joiningDate, e.status, e.archivedAt ?? null, e.createdAt, e.updatedAt],
      );
    }

    for (const att of body.attendance) {
      const a = att as AttendanceRecord;
      await client.query(
        `INSERT INTO attendance (organization_id, employee_id, date, status, note, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (employee_id, date) DO UPDATE SET status = EXCLUDED.status, note = EXCLUDED.note, updated_at = EXCLUDED.updated_at`,
        [orgId, a.employeeId, a.date, a.status, a.note ?? null, a.updatedAt],
      );
    }

    for (const adv of body.advances) {
      const a = adv as Advance;
      await client.query(
        `INSERT INTO advances (id, organization_id, employee_id, date, amount, note, status, installments, recovery_start_month, recovered, over_cap, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           ON CONFLICT (id) DO NOTHING`,
        [a.id, orgId, a.employeeId, a.date, a.amount, a.note, a.status, a.installments, a.recoveryStartMonth, a.recovered, Boolean(a.overCap), a.createdAt, a.updatedAt],
      );
    }

    for (const adj of body.adjustments) {
      const a = adj as PayrollAdjustment;
      await client.query(
        `INSERT INTO payroll_adjustments (organization_id, employee_id, month, bonus, other_deductions, note)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (employee_id, month) DO UPDATE SET bonus = EXCLUDED.bonus, other_deductions = EXCLUDED.other_deductions, note = EXCLUDED.note`,
        [orgId, a.employeeId, a.month, a.bonus, a.otherDeductions, a.note ?? null],
      );
    }

    for (const pm of body.payrollMonths) {
      const p = pm as PayrollMonth;
      await client.query(
        `INSERT INTO payroll_months (organization_id, month, finalized, finalized_at, finalized_by, rows)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (organization_id, month) DO NOTHING`,
        [orgId, p.month, p.finalized, p.finalizedAt ?? null, p.finalizedBy ?? null, p.rows ? JSON.stringify(p.rows) : null],
      );
    }

    if (body.activities && Array.isArray(body.activities) && body.activities.length > 0) {
      for (const act of body.activities) {
        const a = act as ActivityEntry;
        await client.query(
          `INSERT INTO activities (id, organization_id, at, type, message, meta)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (id) DO NOTHING`,
          [a.id, orgId, a.at, a.type, a.message, a.meta ? JSON.stringify(a.meta) : null],
        );
      }
    }
  });
  res.json({ success: true });
}
