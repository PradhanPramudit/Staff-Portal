import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import { pool, withTransaction } from '../db.js';
import {
  requireRecord,
  readString,
  readEnum,
  readNullableInt,
  requireRow,
  HttpError,
} from '../validate.js';
import { normalizeEmail, validatePassword, slugifyBusinessName } from './auth.js';
import type {
  Organization,
  OrganizationPlan,
  OrganizationStatus,
  SuperAdminOrganizationSummary,
} from '../types.js';

const PLAN_DEFAULT_LIMITS: Record<OrganizationPlan, number | null> = {
  free: 10,
  pro: 50,
  enterprise: null,
};

export async function listOrganizations(_req: Request, res: Response): Promise<void> {
  const { rows } = await pool.query<SuperAdminOrganizationSummary>(
    `SELECT o.id, o.name, o.slug, o.status, o.plan,
            o.max_employees AS "maxEmployees",
            o.created_at::text AS "createdAt",
            o.updated_at::text AS "updatedAt",
            u.full_name AS "ownerName",
            u.email AS "ownerEmail",
            u.last_login_at::text AS "lastLoginAt",
            COALESCE(e.active_count, 0)::int AS "activeEmployeeCount",
            COALESCE(e.total_count, 0)::int AS "totalEmployeeCount"
       FROM organizations o
       LEFT JOIN LATERAL (
         SELECT full_name, email, last_login_at
           FROM users
          WHERE organization_id = o.id AND role = 'org_admin'
          ORDER BY created_at ASC
          LIMIT 1
       ) u ON true
       LEFT JOIN LATERAL (
         SELECT COUNT(*) FILTER (WHERE archived_at IS NULL AND status = 'active') AS active_count,
                COUNT(*) FILTER (WHERE archived_at IS NULL) AS total_count
           FROM employees
          WHERE organization_id = o.id
       ) e ON true
      ORDER BY o.created_at DESC`,
  );
  res.json(rows);
}

export async function createOrganization(req: Request, res: Response): Promise<void> {
  const body = requireRecord(req.body);
  const businessName = readString(body, 'businessName');
  const ownerName = readString(body, 'ownerName');
  const ownerEmail = normalizeEmail(readString(body, 'ownerEmail'));
  const ownerPassword = validatePassword(readString(body, 'ownerPassword'));
  const plan = readEnum<OrganizationPlan>(body, 'plan', ['free', 'pro', 'enterprise'], 'free');
  const maxEmployees = readNullableInt(body, 'maxEmployees', PLAN_DEFAULT_LIMITS[plan], { min: 1 });

  const { rows: existingUser } = await pool.query<{ id: string }>(
    'SELECT id FROM users WHERE email = $1 LIMIT 1',
    [ownerEmail],
  );
  if (existingUser.length > 0) {
    throw new HttpError(409, 'A user with this email already exists');
  }

  const orgId = `org-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const userId = `usr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const slug = slugifyBusinessName(businessName);
  const passwordHash = await bcrypt.hash(ownerPassword, 12);

  const created = await withTransaction(async (client) => {
    const { rows: orgRows } = await client.query<Organization>(
      `INSERT INTO organizations (id, name, slug, status, plan, max_employees)
       VALUES ($1, $2, $3, 'active', $4, $5)
       RETURNING id, name, slug, status, plan, max_employees AS "maxEmployees",
                 created_at::text AS "createdAt", updated_at::text AS "updatedAt"`,
      [orgId, businessName, slug, plan, maxEmployees],
    );
    const org = requireRow(orgRows, 'Organization');

    await client.query(
      `INSERT INTO settings (organization_id, business_name)
       VALUES ($1, $2)`,
      [orgId, businessName],
    );

    await client.query(
      `INSERT INTO users (id, organization_id, full_name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, $5, 'org_admin')`,
      [userId, orgId, ownerName, ownerEmail, passwordHash],
    );

    return org;
  });

  res.status(201).json({
    ...created,
    ownerName,
    ownerEmail,
    lastLoginAt: null,
    activeEmployeeCount: 0,
    totalEmployeeCount: 0,
  } satisfies SuperAdminOrganizationSummary);
}

export async function updateOrganization(req: Request, res: Response): Promise<void> {
  const id = req.params['id'] as string;
  const existing = requireRow(
    (
      await pool.query<Organization>(
        `SELECT id, name, slug, status, plan, max_employees AS "maxEmployees",
                created_at::text AS "createdAt", updated_at::text AS "updatedAt"
           FROM organizations WHERE id = $1`,
        [id],
      )
    ).rows,
    'Organization',
  );

  const body = requireRecord(req.body);
  const name = readString(body, 'name', existing.name);
  const status = readEnum<OrganizationStatus>(body, 'status', ['active', 'suspended'], existing.status);
  const plan = readEnum<OrganizationPlan>(body, 'plan', ['free', 'pro', 'enterprise'], existing.plan);
  const maxEmployees = readNullableInt(body, 'maxEmployees', existing.maxEmployees, { min: 1 });

  const updated = await withTransaction(async (client) => {
    const { rows } = await client.query<Organization>(
      `UPDATE organizations
          SET name = $2, status = $3, plan = $4, max_employees = $5, updated_at = now()
        WHERE id = $1
        RETURNING id, name, slug, status, plan, max_employees AS "maxEmployees",
                  created_at::text AS "createdAt", updated_at::text AS "updatedAt"`,
      [id, name, status, plan, maxEmployees],
    );

    if (name !== existing.name) {
      await client.query(
        `UPDATE settings SET business_name = $2 WHERE organization_id = $1`,
        [id, name],
      );
    }

    // Immediately terminate all active sessions when suspending an organization
    if (status === 'suspended') {
      await client.query(
        `DELETE FROM sessions
          WHERE user_id IN (SELECT id FROM users WHERE organization_id = $1)`,
        [id],
      );
    }

    return requireRow(rows, 'Organization');
  });

  res.json(updated);
}

export async function resetOrganizationPassword(req: Request, res: Response): Promise<void> {
  const id = req.params['id'] as string;
  const body = requireRecord(req.body);
  const newPassword = validatePassword(readString(body, 'newPassword'));

  const { rows: userRows } = await pool.query<{ id: string }>(
    `SELECT id FROM users WHERE organization_id = $1 AND role = 'org_admin'`,
    [id],
  );
  if (userRows.length === 0) {
    throw new HttpError(404, 'Organization owner account not found');
  }

  const passwordHash = await bcrypt.hash(newPassword, 12);

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE users
          SET password_hash = $2, updated_at = now()
        WHERE organization_id = $1 AND role = 'org_admin'`,
      [id, passwordHash],
    );
    await client.query(
      `DELETE FROM sessions
        WHERE user_id IN (SELECT id FROM users WHERE organization_id = $1)`,
      [id],
    );
  });

  res.json({ success: true });
}

export async function deleteOrganization(req: Request, res: Response): Promise<void> {
  const id = req.params['id'] as string;
  const { rowCount } = await pool.query('DELETE FROM organizations WHERE id = $1', [id]);
  if (!rowCount) {
    throw new HttpError(404, 'Organization not found');
  }
  res.status(204).send();
}
