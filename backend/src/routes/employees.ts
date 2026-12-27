import type { Request, Response } from 'express';
import { pool } from '../db.js';
import { requireRecord, readString, readInt, readEnum, readDate, readNullableTimestamp, requireRow, HttpError } from '../validate.js';
import type { Employee, EmployeeStatus } from '../types.js';

export async function listEmployees(_req: Request, res: Response): Promise<void> {
  const { rows } = await pool.query<Employee>(
    `SELECT id, full_name AS "fullName", phone, department, role, base_salary AS "baseSalary",
            joining_date::text AS "joiningDate", status, archived_at AS "archivedAt",
            created_at AS "createdAt", updated_at AS "updatedAt"
       FROM employees
      ORDER BY created_at DESC`,
  );
  res.json(rows);
}

export async function getEmployee(req: Request, res: Response): Promise<void> {
  const { rows } = await pool.query<Employee>(
    `SELECT id, full_name AS "fullName", phone, department, role, base_salary AS "baseSalary",
            joining_date::text AS "joiningDate", status, archived_at AS "archivedAt",
            created_at AS "createdAt", updated_at AS "updatedAt"
       FROM employees
      WHERE id = $1`,
    [req.params['id']],
  );
  res.json(requireRow(rows, 'Employee'));
}

export async function createEmployee(req: Request, res: Response): Promise<void> {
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

  // Prevent ambiguous duplicate employee names (case-insensitive)
  const { rows: dupRows } = await pool.query<{ id: string }>(
    `SELECT id FROM employees WHERE LOWER(TRIM(full_name)) = LOWER(TRIM($1)) LIMIT 1`,
    [fullName],
  );
  if (dupRows.length > 0) {
    throw new HttpError(
      409,
      `An employee named "${fullName}" already exists. Please add a small identifier (e.g. department or #2) to distinguish them.`,
    );
  }

  const { rows } = await pool.query<Employee>(
    `INSERT INTO employees (id, full_name, phone, department, role, base_salary, joining_date, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING id, full_name AS "fullName", phone, department, role, base_salary AS "baseSalary",
               joining_date::text AS "joiningDate", status, archived_at AS "archivedAt",
               created_at AS "createdAt", updated_at AS "updatedAt"`,
    [id, fullName, phone, department, role, baseSalary, joiningDate, status, now, now],
  );
  res.status(201).json(requireRow(rows, 'Employee'));
}

export async function updateEmployee(req: Request, res: Response): Promise<void> {
  const id = req.params['id'];
  const existing = requireRow(
    (
      await pool.query<Employee>(
        `SELECT id, full_name AS "fullName", phone, department, role, base_salary AS "baseSalary",
                joining_date::text AS "joiningDate", status, archived_at AS "archivedAt",
                created_at AS "createdAt", updated_at AS "updatedAt"
           FROM employees WHERE id = $1`,
        [id],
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

  // Prevent ambiguous duplicate employee names on rename
  const { rows: dupRows } = await pool.query<{ id: string }>(
    `SELECT id FROM employees WHERE LOWER(TRIM(full_name)) = LOWER(TRIM($1)) AND id <> $2 LIMIT 1`,
    [fullName, id],
  );
  if (dupRows.length > 0) {
    throw new HttpError(
      409,
      `An employee named "${fullName}" already exists. Please add a small identifier (e.g. department or #2) to distinguish them.`,
    );
  }

  const { rows } = await pool.query<Employee>(
    `UPDATE employees
        SET full_name = $2, phone = $3, department = $4, role = $5, base_salary = $6,
            joining_date = $7, status = $8, archived_at = $9, updated_at = now()
      WHERE id = $1
      RETURNING id, full_name AS "fullName", phone, department, role, base_salary AS "baseSalary",
                joining_date::text AS "joiningDate", status, archived_at AS "archivedAt",
                created_at AS "createdAt", updated_at AS "updatedAt"`,
    [id, fullName, phone, department, role, baseSalary, joiningDate, status, archivedAt],
  );
  res.json(requireRow(rows, 'Employee'));
}

export async function deleteEmployee(req: Request, res: Response): Promise<void> {
  await pool.query('DELETE FROM employees WHERE id = $1', [req.params['id']]);
  res.status(204).send();
}
