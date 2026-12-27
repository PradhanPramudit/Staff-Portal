import type { Request, Response } from 'express';
import { pool } from '../db.js';
import { requireRecord, readString, readInt, readEnum, readDate, readNullableTimestamp, requireRow, HttpError } from '../validate.js';
import { getOrgId } from '../middleware/auth.js';
import type { Employee, EmployeeStatus } from '../types.js';

const EMPLOYEE_SELECT = `id, full_name AS "fullName", phone, department, role, base_salary AS "baseSalary",
            joining_date::text AS "joiningDate", status, archived_at AS "archivedAt",
            created_at AS "createdAt", updated_at AS "updatedAt"`;

export async function listEmployees(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const { rows } = await pool.query<Employee>(
    `SELECT ${EMPLOYEE_SELECT}
       FROM employees
      WHERE organization_id = $1
      ORDER BY created_at DESC`,
    [orgId],
  );
  res.json(rows);
}

export async function getEmployee(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const { rows } = await pool.query<Employee>(
    `SELECT ${EMPLOYEE_SELECT}
       FROM employees
      WHERE id = $1 AND organization_id = $2`,
    [req.params['id'], orgId],
  );
  res.json(requireRow(rows, 'Employee'));
}

export async function createEmployee(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const maxEmployees = req.auth?.organization?.maxEmployees ?? null;

  if (maxEmployees !== null) {
    const { rows: countRows } = await pool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count
         FROM employees
        WHERE organization_id = $1 AND archived_at IS NULL`,
      [orgId],
    );
    const currentCount = countRows[0]?.count ?? 0;
    if (currentCount >= maxEmployees) {
      throw new HttpError(
        403,
        `Employee limit reached (${maxEmployees} staff on your current plan). Please contact support to upgrade.`,
      );
    }
  }

  const body = requireRecord(req.body);
  const id = `emp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const fullName = readString(body, 'fullName');
  const phone = readString(body, 'phone', '', true);
  const department = readString(body, 'department', '', true);
  const role = readString(body, 'role', '', true);
  const baseSalary = readInt(body, 'baseSalary', undefined, { min: 0 });
  const joiningDate = readDate(body, 'joiningDate');
  const status = readEnum<EmployeeStatus>(body, 'status', ['active', 'inactive'], 'active');
  const now = new Date().toISOString();

  // Prevent ambiguous duplicate employee names within the same organization
  const { rows: dupRows } = await pool.query<{ id: string }>(
    `SELECT id FROM employees
      WHERE organization_id = $1
        AND LOWER(TRIM(full_name)) = LOWER(TRIM($2))
      LIMIT 1`,
    [orgId, fullName],
  );
  if (dupRows.length > 0) {
    throw new HttpError(
      409,
      `An employee named "${fullName}" already exists. Please add a small identifier (e.g. department or #2) to distinguish them.`,
    );
  }

  const { rows } = await pool.query<Employee>(
    `INSERT INTO employees (id, organization_id, full_name, phone, department, role, base_salary, joining_date, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING ${EMPLOYEE_SELECT}`,
    [id, orgId, fullName, phone, department, role, baseSalary, joiningDate, status, now, now],
  );
  res.status(201).json(requireRow(rows, 'Employee'));
}

export async function updateEmployee(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const id = req.params['id'];
  const existing = requireRow(
    (
      await pool.query<Employee>(
        `SELECT ${EMPLOYEE_SELECT}
           FROM employees
          WHERE id = $1 AND organization_id = $2`,
        [id, orgId],
      )
    ).rows,
    'Employee',
  );

  const body = requireRecord(req.body);
  const fullName = readString(body, 'fullName', existing.fullName);
  const phone = readString(body, 'phone', existing.phone, true);
  const department = readString(body, 'department', existing.department, true);
  const role = readString(body, 'role', existing.role, true);
  const baseSalary = readInt(body, 'baseSalary', existing.baseSalary, { min: 0 });
  const joiningDate = readDate(body, 'joiningDate', existing.joiningDate);
  const status = readEnum<EmployeeStatus>(body, 'status', ['active', 'inactive'], existing.status);
  const archivedAt = readNullableTimestamp(body, 'archivedAt', existing.archivedAt ?? null);

  // Prevent ambiguous duplicate employee names within the same organization
  const { rows: dupRows } = await pool.query<{ id: string }>(
    `SELECT id FROM employees
      WHERE organization_id = $1
        AND LOWER(TRIM(full_name)) = LOWER(TRIM($2))
        AND id <> $3
      LIMIT 1`,
    [orgId, fullName, id],
  );
  if (dupRows.length > 0) {
    throw new HttpError(
      409,
      `An employee named "${fullName}" already exists. Please add a small identifier (e.g. department or #2) to distinguish them.`,
    );
  }

  const { rows } = await pool.query<Employee>(
    `UPDATE employees
        SET full_name = $3, phone = $4, department = $5, role = $6, base_salary = $7,
            joining_date = $8, status = $9, archived_at = $10, updated_at = now()
      WHERE id = $1 AND organization_id = $2
      RETURNING ${EMPLOYEE_SELECT}`,
    [id, orgId, fullName, phone, department, role, baseSalary, joiningDate, status, archivedAt],
  );
  res.json(requireRow(rows, 'Employee'));
}

export async function deleteEmployee(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  await pool.query('DELETE FROM employees WHERE id = $1 AND organization_id = $2', [req.params['id'], orgId]);
  res.status(204).send();
}
