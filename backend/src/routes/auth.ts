import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import { pool, withTransaction } from '../db.js';
import { requireRecord, readString, HttpError } from '../validate.js';
import {
  SESSION_COOKIE_NAME,
  hashSessionToken,
  createSession,
  clearSessionCookie,
} from '../middleware/auth.js';
import type { AuthUser, Organization, OrganizationPlan, OrganizationStatus, UserRole } from '../types.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(raw: string): string {
  const email = raw.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) {
    throw new HttpError(400, 'Please enter a valid email address');
  }
  return email;
}

export function validatePassword(raw: string): string {
  if (raw.length < 8) {
    throw new HttpError(400, 'Password must be at least 8 characters long');
  }
  return raw;
}

export function slugifyBusinessName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'org';
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base}-${suffix}`;
}

export async function signup(req: Request, res: Response): Promise<void> {
  const body = requireRecord(req.body);
  const businessName = readString(body, 'businessName');
  const fullName = readString(body, 'fullName');
  const email = normalizeEmail(readString(body, 'email'));
  const password = validatePassword(readString(body, 'password'));

  const { rows: existingUser } = await pool.query<{ id: string }>(
    'SELECT id FROM users WHERE email = $1 LIMIT 1',
    [email],
  );
  if (existingUser.length > 0) {
    throw new HttpError(409, 'An account with this email already exists');
  }

  const orgId = `org-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const userId = `usr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const slug = slugifyBusinessName(businessName);
  const passwordHash = await bcrypt.hash(password, 12);

  const { user, organization } = await withTransaction(async (client) => {
    const { rows: orgRows } = await client.query<Organization>(
      `INSERT INTO organizations (id, name, slug, status, plan, max_employees)
       VALUES ($1, $2, $3, 'active', 'free', 10)
       RETURNING id, name, slug, status, plan, max_employees AS "maxEmployees",
                 created_at::text AS "createdAt", updated_at::text AS "updatedAt"`,
      [orgId, businessName, slug],
    );
    const createdOrg = orgRows[0]!;

    await client.query(
      `INSERT INTO settings (organization_id, business_name)
       VALUES ($1, $2)`,
      [orgId, businessName],
    );

    const { rows: userRows } = await client.query<AuthUser>(
      `INSERT INTO users (id, organization_id, full_name, email, password_hash, role, last_login_at)
       VALUES ($1, $2, $3, $4, $5, 'org_admin', now())
       RETURNING id, organization_id AS "organizationId", full_name AS "fullName", email, role,
                 last_login_at::text AS "lastLoginAt", created_at::text AS "createdAt"`,
      [userId, orgId, fullName, email, passwordHash],
    );
    const createdUser = userRows[0]!;

    return { user: createdUser, organization: createdOrg };
  });

  await createSession(user.id, res);
  res.status(201).json({ user, organization });
}

interface LoginRow {
  id: string;
  organization_id: string | null;
  full_name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  last_login_at: string | null;
  created_at: string;
  org_id: string | null;
  org_name: string | null;
  org_slug: string | null;
  org_status: OrganizationStatus | null;
  org_plan: OrganizationPlan | null;
  org_max_employees: number | null;
  org_created_at: string | null;
  org_updated_at: string | null;
}

export async function login(req: Request, res: Response): Promise<void> {
  const body = requireRecord(req.body);
  const email = normalizeEmail(readString(body, 'email'));
  const password = readString(body, 'password');

  const { rows } = await pool.query<LoginRow>(
    `SELECT u.id, u.organization_id, u.full_name, u.email, u.password_hash, u.role,
            u.last_login_at::text AS last_login_at, u.created_at::text AS created_at,
            o.id AS org_id, o.name AS org_name, o.slug AS org_slug, o.status AS org_status,
            o.plan AS org_plan, o.max_employees AS org_max_employees,
            o.created_at::text AS org_created_at, o.updated_at::text AS org_updated_at
       FROM users u
       LEFT JOIN organizations o ON o.id = u.organization_id
      WHERE u.email = $1`,
    [email],
  );

  const row = rows[0];
  if (!row) {
    throw new HttpError(401, 'Invalid email or password');
  }

  const valid = await bcrypt.compare(password, row.password_hash);
  if (!valid) {
    throw new HttpError(401, 'Invalid email or password');
  }

  if (row.role === 'org_admin' && row.org_status === 'suspended') {
    throw new HttpError(403, 'This organization account has been suspended. Please contact support.');
  }

  const { rows: updatedLogin } = await pool.query<{ last_login_at: string }>(
    `UPDATE users SET last_login_at = now(), updated_at = now()
      WHERE id = $1
      RETURNING last_login_at::text AS last_login_at`,
    [row.id],
  );

  const user: AuthUser = {
    id: row.id,
    organizationId: row.organization_id,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
    lastLoginAt: updatedLogin[0]?.last_login_at ?? row.last_login_at,
    createdAt: row.created_at,
  };

  let organization: Organization | null = null;
  if (row.org_id && row.org_name && row.org_slug && row.org_status && row.org_plan && row.org_created_at && row.org_updated_at) {
    organization = {
      id: row.org_id,
      name: row.org_name,
      slug: row.org_slug,
      status: row.org_status,
      plan: row.org_plan,
      maxEmployees: row.org_max_employees,
      createdAt: row.org_created_at,
      updatedAt: row.org_updated_at,
    };
  }

  await createSession(user.id, res);
  res.json({ user, organization });
}

export async function logout(req: Request, res: Response): Promise<void> {
  const rawToken = typeof req.cookies?.[SESSION_COOKIE_NAME] === 'string'
    ? (req.cookies[SESSION_COOKIE_NAME] as string)
    : '';
  if (rawToken) {
    await pool.query('DELETE FROM sessions WHERE token_hash = $1', [hashSessionToken(rawToken)]);
  }
  clearSessionCookie(res);
  res.status(204).send();
}

export async function me(req: Request, res: Response): Promise<void> {
  if (!req.auth) {
    throw new HttpError(401, 'Authentication required');
  }
  res.json(req.auth);
}
