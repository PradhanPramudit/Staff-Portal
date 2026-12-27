// Admin endpoints for database management (reset/import)
// No `any` types. Strict validation.

import type { Request, Response } from 'express';
import { withTransaction } from '../db.js';
import { readString, readBool, readInt, readNullableInt, readEnum, readNullableString, HttpError } from '../validate.js';
import type { Employee, AttendanceRecord, Advance, PayrollAdjustment, PayrollMonth, ActivityEntry } from '../types.js';

// ============================================================================
// RESET DATABASE
// ============================================================================

export async function resetDatabase(_req: Request, res: Response): Promise<void> {
  await withTransaction(async (client) => {
    await client.query(
      `TRUNCATE TABLE payroll_months, payroll_adjustments, advances, attendance, employees, activities RESTART IDENTITY CASCADE;`
    );
    await client.query(
      `UPDATE settings
         SET business_name = 'Himalayan Enterprises',
             currency_symbol = 'Rs.',
             number_format = 'indian',
             divisor_mode = '30',
             divisor_custom = 30,
             weekly_off = 6,
             theme = 'system',
             max_advance_percent = 100
       WHERE id = 1;`
    );
  });
  res.json({ success: true });
}

// ============================================================================
// IMPORT BACKUP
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
  const body = req.body as RawBackupData;

  // Validate required fields
  if (body.version !== 1) throw new HttpError(400, 'Invalid backup version');
  if (!Array.isArray(body.employees)) throw new HttpError(400, 'employees must be an array');
  if (!Array.isArray(body.attendance)) throw new HttpError(400, 'attendance must be an array');
  if (!Array.isArray(body.advances)) throw new HttpError(400, 'advances must be an array');
  if (!Array.isArray(body.adjustments)) throw new HttpError(400, 'adjustments must be an array');
  if (!Array.isArray(body.payrollMonths)) throw new HttpError(400, 'payrollMonths must be an array');

  // Validate employees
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
    readNullableString(e, 'archivedAt');
    readString(e, 'createdAt', undefined, false);
    readString(e, 'updatedAt', undefined, false);
  }

  // Validate attendance
  for (const att of body.attendance) {
    const a = att as Record<string, unknown>;
    readString(a, 'employeeId', undefined, false);
    readString(a, 'date', undefined, false);
    readEnum(a, 'status', ['present', 'absent', 'half_day', 'paid_leave', 'holiday'], 'present');
    readNullableString(a, 'note');
    readString(a, 'updatedAt', undefined, false);
  }

  // Validate advances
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

  // Validate adjustments
  for (const adj of body.adjustments) {
    const a = adj as Record<string, unknown>;
    readString(a, 'employeeId', undefined, false);
    readString(a, 'month', undefined, false);
    readInt(a, 'bonus', undefined, { min: 0 });
    readInt(a, 'otherDeductions', undefined, { min: 0 });
    readNullableString(a, 'note');
  }

  // Validate payrollMonths
  for (const pm of body.payrollMonths) {
    const p = pm as Record<string, unknown>;
    readString(p, 'month', undefined, false);
    readBool(p, 'finalized');
    readNullableString(p, 'finalizedAt');
    readNullableString(p, 'finalizedBy');
  }

  // Validate settings if provided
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
    // Required key; null means "no weekly off".
    if (s.weeklyOff === undefined) throw new HttpError(400, 'weeklyOff is required');
    readNullableInt(s, 'weeklyOff', null, { min: 0, max: 6 });
    readEnum(s, 'theme', ['system', 'light', 'dark'], 'system');
    readInt(s, 'maxAdvancePercent', 100, { min: 1, max: 200 });
  }

  // Validate activities if provided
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

  // Execute in transaction
  await withTransaction(async (client) => {
    // Clear tables
    await client.query(
      `TRUNCATE TABLE payroll_months, payroll_adjustments, advances, attendance, employees, activities RESTART IDENTITY CASCADE;`
    );

    // Insert settings if provided
    if (body.settings) {
      const s = body.settings as Record<string, unknown>;
      const divisor = s.divisor as Record<string, unknown>;
      await client.query(
        `UPDATE settings
           SET business_name = $1,
               currency_symbol = $2,
               number_format = $3,
               divisor_mode = $4,
               divisor_custom = $5,
               weekly_off = $6,
               theme = $7,
               max_advance_percent = $8
         WHERE id = 1`,
        [s.businessName, s.currencySymbol, s.numberFormat, divisor.mode, divisor.custom, s.weeklyOff, s.theme, readInt(s, 'maxAdvancePercent', 100, { min: 1, max: 200 })]
      );
    }

    // Insert employees (preserve id)
    for (const emp of body.employees) {
      const e = emp as Employee;
      await client.query(
        `INSERT INTO employees (id, full_name, phone, department, role, base_salary, joining_date, status, archived_at, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           ON CONFLICT (id) DO NOTHING`,
        [e.id, e.fullName, e.phone, e.department, e.role, e.baseSalary, e.joiningDate, e.status, e.archivedAt ?? null, e.createdAt, e.updatedAt]
      );
    }

    // Insert attendance
    for (const att of body.attendance) {
      const a = att as AttendanceRecord;
      await client.query(
        `INSERT INTO attendance (employee_id, date, status, note, updated_at)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (employee_id, date) DO UPDATE SET status = EXCLUDED.status, note = EXCLUDED.note, updated_at = EXCLUDED.updated_at`,
        [a.employeeId, a.date, a.status, a.note ?? null, a.updatedAt]
      );
    }

    // Insert advances
    for (const adv of body.advances) {
      const a = adv as Advance;
      await client.query(
        `INSERT INTO advances (id, employee_id, date, amount, note, status, installments, recovery_start_month, recovered, over_cap, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT (id) DO NOTHING`,
        [a.id, a.employeeId, a.date, a.amount, a.note, a.status, a.installments, a.recoveryStartMonth, a.recovered, Boolean(a.overCap), a.createdAt, a.updatedAt]
      );
    }

    // Insert payroll_adjustments
    for (const adj of body.adjustments) {
      const a = adj as PayrollAdjustment;
      await client.query(
        `INSERT INTO payroll_adjustments (employee_id, month, bonus, other_deductions, note)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (employee_id, month) DO UPDATE SET bonus = EXCLUDED.bonus, other_deductions = EXCLUDED.other_deductions, note = EXCLUDED.note`,
        [a.employeeId, a.month, a.bonus, a.otherDeductions, a.note ?? null]
      );
    }

    // Insert payroll_months with JSONB serialization
    for (const pm of body.payrollMonths) {
      const p = pm as PayrollMonth;
      await client.query(
        `INSERT INTO payroll_months (month, finalized, finalized_at, finalized_by, rows)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (month) DO NOTHING`,
        [p.month, p.finalized, p.finalizedAt ?? null, p.finalizedBy ?? null, p.rows ? JSON.stringify(p.rows) : null]
      );
    }

    // Insert activities if provided and table exists
    if (body.activities && Array.isArray(body.activities) && body.activities.length > 0) {
      try {
        for (const act of body.activities) {
          const a = act as ActivityEntry;
          await client.query(
            `INSERT INTO activities (id, at, type, message, meta)
               VALUES ($1, $2, $3, $4, $5)
               ON CONFLICT (id) DO NOTHING`,
            [a.id, a.at, a.type, a.message, a.meta ? JSON.stringify(a.meta) : null]
          );
        }
      } catch (err: unknown) {
        // If activities table doesn't exist, silently skip
        if (!(err instanceof Error && (err.message.includes('does not exist') || err.message.includes('relation') || err.message.includes('does not exist')))) {
          throw err;
        }
      }
    }
  });
  res.json({ success: true });
}
