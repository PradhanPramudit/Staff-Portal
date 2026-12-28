import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import { pool, withTransaction } from '../db.js';
import {
  requireRecord,
  readString,
  readEnum,
  readNullableInt,
  queryString,
  requireRow,
  HttpError,
} from '../validate.js';
import { normalizeEmail, validatePassword, slugifyBusinessName } from './auth.js';
import {
  deriveAuthProvider,
  getPlatformSettings,
  recordAuditLog,
} from '../services/platform.js';
import type {
  AnnouncementLevel,
  Organization,
  OrganizationPlan,
  OrganizationStatus,
  SignupMode,
  SuperAdminAuditLog,
  SuperAdminOrganizationDetail,
  SuperAdminOrganizationSummary,
} from '../types.js';

const PLAN_DEFAULT_LIMITS: Record<OrganizationPlan, number | null> = {
  free: 10,
  pro: 50,
  enterprise: null,
};

function readOptionalBool(
  o: Record<string, unknown>,
  key: string,
  fallback: boolean,
): boolean {
  const v = o[key];
  if (v === undefined) return fallback;
  if (typeof v !== 'boolean') throw new HttpError(400, `${key} must be a boolean`);
  return v;
}

function generateStrongPassword(length = 12): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;

  const chars = [
    upper[crypto.randomInt(0, upper.length)]!,
    lower[crypto.randomInt(0, lower.length)]!,
    digits[crypto.randomInt(0, digits.length)]!,
    symbols[crypto.randomInt(0, symbols.length)]!,
  ];
  for (let i = chars.length; i < length; i++) {
    chars.push(all[crypto.randomInt(0, all.length)]!);
  }
  // Fisher-Yates shuffle with crypto.randomInt
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }
  return chars.join('');
}

interface OrgListRow {
  id: string;
  name: string;
  slug: string;
  status: OrganizationStatus;
  plan: OrganizationPlan;
  maxEmployees: number | null;
  createdAt: string;
  updatedAt: string;
  ownerName: string | null;
  ownerEmail: string | null;
  ownerEmailVerified: boolean | null;
  ownerHasPassword: boolean | null;
  ownerGoogleId: string | null;
  ownerMustChangePassword: boolean | null;
  lastLoginAt: string | null;
  activeEmployeeCount: number;
  totalEmployeeCount: number;
}

function mapOrgRow(r: OrgListRow): SuperAdminOrganizationSummary {
  return {
    id: r.id,
    name: r.name,
    slug: r.slug,
    status: r.status,
    plan: r.plan,
    maxEmployees: r.maxEmployees,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    ownerName: r.ownerName,
    ownerEmail: r.ownerEmail,
    ownerEmailVerified: r.ownerEmailVerified ?? true,
    ownerAuthProvider: deriveAuthProvider(r.ownerHasPassword ? 'set' : null, r.ownerGoogleId),
    ownerMustChangePassword: r.ownerMustChangePassword ?? false,
    lastLoginAt: r.lastLoginAt,
    activeEmployeeCount: r.activeEmployeeCount,
    totalEmployeeCount: r.totalEmployeeCount,
  };
}

export async function listOrganizations(_req: Request, res: Response): Promise<void> {
  const { rows } = await pool.query<OrgListRow>(
    `SELECT o.id, o.name, o.slug, o.status, o.plan,
            o.max_employees AS "maxEmployees",
            o.created_at::text AS "createdAt",
            o.updated_at::text AS "updatedAt",
            u.full_name AS "ownerName",
            u.email AS "ownerEmail",
            u.email_verified AS "ownerEmailVerified",
            (u.password_hash IS NOT NULL) AS "ownerHasPassword",
            u.google_id AS "ownerGoogleId",
            u.must_change_password AS "ownerMustChangePassword",
            u.last_login_at::text AS "lastLoginAt",
            COALESCE(e.active_count, 0)::int AS "activeEmployeeCount",
            COALESCE(e.total_count, 0)::int AS "totalEmployeeCount"
       FROM organizations o
       LEFT JOIN LATERAL (
         SELECT full_name, email, email_verified, password_hash, google_id, must_change_password, last_login_at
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
      ORDER BY
        CASE WHEN o.status = 'pending' THEN 0 ELSE 1 END ASC,
        o.created_at DESC`,
  );
  res.json(rows.map(mapOrgRow));
}

interface OrgDetailExtraRow {
  archivedEmployeeCount: number;
  activeSessionCount: number;
  attendanceRecordCount: number;
  lastAttendanceDate: string | null;
  activeAdvanceCount: number;
  pendingAdvanceCount: number;
  unrecoveredAdvancePaisa: number;
  finalizedPayrollCount: number;
  lastFinalizedMonth: string | null;
  activityCount: number;
}

export async function getOrganizationDetail(req: Request, res: Response): Promise<void> {
  const id = req.params['id'] as string;

  const { rows: baseRows } = await pool.query<OrgListRow>(
    `SELECT o.id, o.name, o.slug, o.status, o.plan,
            o.max_employees AS "maxEmployees",
            o.created_at::text AS "createdAt",
            o.updated_at::text AS "updatedAt",
            u.full_name AS "ownerName",
            u.email AS "ownerEmail",
            u.email_verified AS "ownerEmailVerified",
            (u.password_hash IS NOT NULL) AS "ownerHasPassword",
            u.google_id AS "ownerGoogleId",
            u.must_change_password AS "ownerMustChangePassword",
            u.last_login_at::text AS "lastLoginAt",
            COALESCE(e.active_count, 0)::int AS "activeEmployeeCount",
            COALESCE(e.total_count, 0)::int AS "totalEmployeeCount"
       FROM organizations o
       LEFT JOIN LATERAL (
         SELECT full_name, email, email_verified, password_hash, google_id, must_change_password, last_login_at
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
      WHERE o.id = $1`,
    [id],
  );

  const base = mapOrgRow(requireRow(baseRows, 'Organization'));

  const { rows: extraRows } = await pool.query<OrgDetailExtraRow>(
    `SELECT
       (SELECT COUNT(*)::int FROM employees WHERE organization_id = $1 AND archived_at IS NOT NULL) AS "archivedEmployeeCount",
       (SELECT COUNT(*)::int
          FROM sessions s
          JOIN users u ON u.id = s.user_id
         WHERE u.organization_id = $1 AND s.expires_at > now()) AS "activeSessionCount",
       (SELECT COUNT(*)::int FROM attendance WHERE organization_id = $1) AS "attendanceRecordCount",
       (SELECT MAX(date)::text FROM attendance WHERE organization_id = $1) AS "lastAttendanceDate",
       (SELECT COUNT(*)::int FROM advances WHERE organization_id = $1 AND status IN ('pending', 'approved')) AS "activeAdvanceCount",
       (SELECT COUNT(*)::int FROM advances WHERE organization_id = $1 AND status = 'pending') AS "pendingAdvanceCount",
       COALESCE((SELECT SUM(GREATEST(amount - recovered, 0))::bigint FROM advances WHERE organization_id = $1 AND status IN ('pending', 'approved')), 0) AS "unrecoveredAdvancePaisa",
       (SELECT COUNT(*)::int FROM payroll_months WHERE organization_id = $1 AND finalized = true) AS "finalizedPayrollCount",
       (SELECT MAX(month) FROM payroll_months WHERE organization_id = $1 AND finalized = true) AS "lastFinalizedMonth",
       (SELECT COUNT(*)::int FROM activities WHERE organization_id = $1) AS "activityCount"`,
    [id],
  );

  const extra = extraRows[0]!;
  const detail: SuperAdminOrganizationDetail = {
    ...base,
    ...extra,
  };
  res.json(detail);
}

export async function createOrganization(req: Request, res: Response): Promise<void> {
  const body = requireRecord(req.body);
  const businessName = readString(body, 'businessName');
  const ownerName = readString(body, 'ownerName');
  const ownerEmail = normalizeEmail(readString(body, 'ownerEmail'));
  const ownerPassword = validatePassword(readString(body, 'ownerPassword'));
  const plan = readEnum<OrganizationPlan>(body, 'plan', ['free', 'pro', 'enterprise'], 'free');
  const maxEmployees = readNullableInt(body, 'maxEmployees', PLAN_DEFAULT_LIMITS[plan], { min: 1 });
  const mustChangePassword = readOptionalBool(body, 'mustChangePassword', true);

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
      `INSERT INTO users (
         id, organization_id, full_name, email, password_hash,
         email_verified, must_change_password, role
       )
       VALUES ($1, $2, $3, $4, $5, true, $6, 'org_admin')`,
      [userId, orgId, ownerName, ownerEmail, passwordHash, mustChangePassword],
    );

    await recordAuditLog({
      db: client,
      actorUserId: req.auth?.user.id ?? null,
      actorEmail: req.auth?.user.email ?? 'super_admin',
      action: 'org.created',
      targetOrgId: org.id,
      targetOrgName: org.name,
      details: {
        ownerEmail,
        plan,
        maxEmployees,
        mustChangePassword,
      },
      req,
    });

    return org;
  });

  res.status(201).json({
    ...created,
    ownerName,
    ownerEmail,
    ownerEmailVerified: true,
    ownerAuthProvider: 'local',
    ownerMustChangePassword: mustChangePassword,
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
  const status = readEnum<OrganizationStatus>(
    body,
    'status',
    ['active', 'pending', 'suspended'],
    existing.status,
  );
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

    let auditAction = 'org.updated';
    if (existing.status === 'pending' && status === 'active') {
      auditAction = 'org.approved';
    } else if (existing.status !== 'suspended' && status === 'suspended') {
      auditAction = 'org.suspended';
    } else if (existing.status === 'suspended' && status === 'active') {
      auditAction = 'org.reactivated';
    }

    await recordAuditLog({
      db: client,
      actorUserId: req.auth?.user.id ?? null,
      actorEmail: req.auth?.user.email ?? 'super_admin',
      action: auditAction,
      targetOrgId: id,
      targetOrgName: name,
      details: {
        previousStatus: existing.status,
        status,
        previousPlan: existing.plan,
        plan,
        previousMaxEmployees: existing.maxEmployees,
        maxEmployees,
      },
      req,
    });

    return requireRow(rows, 'Organization');
  });

  res.json(updated);
}

export async function resetOrganizationPassword(req: Request, res: Response): Promise<void> {
  const id = req.params['id'] as string;
  const body = requireRecord(req.body);
  const generateRandom = readOptionalBool(body, 'generateRandom', false);
  const mustChangePassword = readOptionalBool(body, 'mustChangePassword', true);

  const chosenPassword = generateRandom
    ? generateStrongPassword(12)
    : validatePassword(readString(body, 'newPassword'));

  const { rows: orgRows } = await pool.query<{ name: string; ownerEmail: string | null }>(
    `SELECT o.name,
            (SELECT email FROM users WHERE organization_id = o.id AND role = 'org_admin' ORDER BY created_at ASC LIMIT 1) AS "ownerEmail"
       FROM organizations o
      WHERE o.id = $1`,
    [id],
  );
  const org = requireRow(orgRows, 'Organization');
  if (!org.ownerEmail) {
    throw new HttpError(404, 'Organization owner account not found');
  }

  const passwordHash = await bcrypt.hash(chosenPassword, 12);

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE users
          SET password_hash = $2,
              must_change_password = $3,
              updated_at = now()
        WHERE organization_id = $1 AND role = 'org_admin'`,
      [id, passwordHash, mustChangePassword],
    );
    await client.query(
      `DELETE FROM sessions
        WHERE user_id IN (SELECT id FROM users WHERE organization_id = $1)`,
      [id],
    );

    await recordAuditLog({
      db: client,
      actorUserId: req.auth?.user.id ?? null,
      actorEmail: req.auth?.user.email ?? 'super_admin',
      action: 'org.password_reset',
      targetOrgId: id,
      targetOrgName: org.name,
      details: {
        ownerEmail: org.ownerEmail,
        mode: generateRandom ? 'generated' : 'custom',
        mustChangePassword,
      },
      req,
    });
  });

  res.json({
    success: true,
    ...(generateRandom ? { generatedPassword: chosenPassword } : {}),
  });
}

export async function verifyOrganizationOwnerEmail(req: Request, res: Response): Promise<void> {
  const id = req.params['id'] as string;
  const { rows: orgRows } = await pool.query<{ name: string }>(
    'SELECT name FROM organizations WHERE id = $1',
    [id],
  );
  const org = requireRow(orgRows, 'Organization');

  await withTransaction(async (client) => {
    const { rowCount } = await client.query(
      `UPDATE users
          SET email_verified = true, updated_at = now()
        WHERE organization_id = $1 AND role = 'org_admin'`,
      [id],
    );
    if (!rowCount) {
      throw new HttpError(404, 'Organization owner account not found');
    }
    await client.query(
      `UPDATE auth_tokens
          SET used_at = now()
        WHERE purpose = 'email_verification'
          AND used_at IS NULL
          AND user_id IN (SELECT id FROM users WHERE organization_id = $1)`,
      [id],
    );
    await recordAuditLog({
      db: client,
      actorUserId: req.auth?.user.id ?? null,
      actorEmail: req.auth?.user.email ?? 'super_admin',
      action: 'org.email_verified',
      targetOrgId: id,
      targetOrgName: org.name,
      req,
    });
  });

  res.json({ success: true });
}

export async function revokeOrganizationSessions(req: Request, res: Response): Promise<void> {
  const id = req.params['id'] as string;
  const { rows: orgRows } = await pool.query<{ name: string }>(
    'SELECT name FROM organizations WHERE id = $1',
    [id],
  );
  const org = requireRow(orgRows, 'Organization');

  const revokedCount = await withTransaction(async (client) => {
    const { rowCount } = await client.query(
      `DELETE FROM sessions
        WHERE user_id IN (SELECT id FROM users WHERE organization_id = $1)`,
      [id],
    );

    await recordAuditLog({
      db: client,
      actorUserId: req.auth?.user.id ?? null,
      actorEmail: req.auth?.user.email ?? 'super_admin',
      action: 'org.sessions_revoked',
      targetOrgId: id,
      targetOrgName: org.name,
      details: { revokedCount: rowCount ?? 0 },
      req,
    });

    return rowCount ?? 0;
  });

  res.json({ success: true, revokedCount });
}

export async function deleteOrganization(req: Request, res: Response): Promise<void> {
  const id = req.params['id'] as string;

  await withTransaction(async (client) => {
    const { rows } = await client.query<{ name: string; plan: OrganizationPlan; slug: string }>(
      'SELECT name, plan, slug FROM organizations WHERE id = $1',
      [id],
    );
    const org = requireRow(rows, 'Organization');

    await client.query('DELETE FROM organizations WHERE id = $1', [id]);

    await recordAuditLog({
      db: client,
      actorUserId: req.auth?.user.id ?? null,
      actorEmail: req.auth?.user.email ?? 'super_admin',
      action: 'org.deleted',
      targetOrgId: id,
      targetOrgName: org.name,
      details: { slug: org.slug, plan: org.plan },
      req,
    });
  });

  res.status(204).send();
}

// ============================================================================
// PLATFORM CONTROLS (SIGNUP GATE, EMAIL VERIFICATION GATE, GLOBAL BANNER)
// ============================================================================

export async function getSuperAdminPlatformSettings(_req: Request, res: Response): Promise<void> {
  const settings = await getPlatformSettings();
  res.json(settings);
}

export async function updateSuperAdminPlatformSettings(req: Request, res: Response): Promise<void> {
  const current = await getPlatformSettings();
  const body = requireRecord(req.body);

  const signupMode = readEnum<SignupMode>(
    body,
    'signupMode',
    ['open', 'approval', 'closed'],
    current.signupMode,
  );
  const requireEmailVerification = readOptionalBool(
    body,
    'requireEmailVerification',
    current.requireEmailVerification,
  );
  const announcementEnabled = readOptionalBool(
    body,
    'announcementEnabled',
    current.announcementEnabled,
  );
  const announcementMessage = readString(
    body,
    'announcementMessage',
    current.announcementMessage,
    true,
  );
  const announcementLevel = readEnum<AnnouncementLevel>(
    body,
    'announcementLevel',
    ['info', 'warning', 'critical'],
    current.announcementLevel,
  );

  if (announcementEnabled && !announcementMessage.trim()) {
    throw new HttpError(400, 'Please enter an announcement message before enabling the global banner');
  }

  const updated = await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO platform_settings (
         id, signup_mode, require_email_verification,
         announcement_enabled, announcement_message, announcement_level, updated_at
       )
       VALUES (1, $1, $2, $3, $4, $5, now())
       ON CONFLICT (id) DO UPDATE
         SET signup_mode = EXCLUDED.signup_mode,
             require_email_verification = EXCLUDED.require_email_verification,
             announcement_enabled = EXCLUDED.announcement_enabled,
             announcement_message = EXCLUDED.announcement_message,
             announcement_level = EXCLUDED.announcement_level,
             updated_at = now()`,
      [
        signupMode,
        requireEmailVerification,
        announcementEnabled,
        announcementMessage,
        announcementLevel,
      ],
    );

    await recordAuditLog({
      db: client,
      actorUserId: req.auth?.user.id ?? null,
      actorEmail: req.auth?.user.email ?? 'super_admin',
      action: 'platform.settings_updated',
      details: {
        signupMode,
        requireEmailVerification,
        announcementEnabled,
        announcementLevel,
        announcementMessage: announcementEnabled ? announcementMessage : '',
      },
      req,
    });

    return getPlatformSettings(client);
  });

  res.json(updated);
}

// ============================================================================
// SUPER ADMIN AUDIT LOGS
// ============================================================================

export async function listSuperAdminAuditLogs(req: Request, res: Response): Promise<void> {
  const rawLimit = queryString(req.query['limit'], 'limit');
  const limit = rawLimit ? Math.min(500, Math.max(1, Number(rawLimit) || 100)) : 100;
  const orgIdFilter = queryString(req.query['orgId'], 'orgId');

  const params: unknown[] = [];
  let whereClause = '';
  if (orgIdFilter) {
    params.push(orgIdFilter);
    whereClause = `WHERE target_org_id = $1`;
  }
  params.push(limit);

  const { rows } = await pool.query<SuperAdminAuditLog>(
    `SELECT id,
            actor_user_id AS "actorUserId",
            actor_email AS "actorEmail",
            action,
            target_org_id AS "targetOrgId",
            target_org_name AS "targetOrgName",
            details,
            ip_address AS "ipAddress",
            created_at::text AS "createdAt"
       FROM super_admin_audit_logs
       ${whereClause}
      ORDER BY created_at DESC
      LIMIT $${params.length}`,
    params,
  );

  res.json(rows);
}
