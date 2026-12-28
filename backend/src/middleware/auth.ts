import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { pool } from '../db.js';
import { config } from '../config.js';
import { HttpError } from '../validate.js';
import { deriveAuthProvider } from '../services/platform.js';
import type {
  AnnouncementLevel,
  AuthContext,
  AuthUser,
  Organization,
  OrganizationPlan,
  OrganizationStatus,
  PlatformAnnouncement,
  UserRole,
} from '../types.js';

export const SESSION_COOKIE_NAME = 'sp_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function getRequestSessionTokenHash(req: Request): string | null {
  const rawToken =
    typeof req.cookies?.[SESSION_COOKIE_NAME] === 'string'
      ? (req.cookies[SESSION_COOKIE_NAME] as string)
      : '';
  return rawToken ? hashSessionToken(rawToken) : null;
}

export async function createSession(userId: string, res: Response): Promise<void> {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await pool.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, $3)`,
    [tokenHash, userId, expiresAt.toISOString()],
  );

  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    maxAge: SESSION_TTL_MS,
    path: '/',
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
  });
}

interface SessionLookupRow {
  user_id: string;
  organization_id: string | null;
  full_name: string;
  email: string;
  role: UserRole;
  has_password: boolean;
  google_id: string | null;
  email_verified: boolean;
  must_change_password: boolean;
  last_login_at: string | null;
  user_created_at: string;
  org_id: string | null;
  org_name: string | null;
  org_slug: string | null;
  org_status: OrganizationStatus | null;
  org_plan: OrganizationPlan | null;
  org_max_employees: number | null;
  org_created_at: string | null;
  org_updated_at: string | null;
  require_email_verification: boolean;
  announcement_enabled: boolean;
  announcement_message: string;
  announcement_level: AnnouncementLevel;
  announcement_updated_at: string;
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const tokenHash = getRequestSessionTokenHash(req);
    if (!tokenHash) {
      throw new HttpError(401, 'Authentication required');
    }

    const { rows } = await pool.query<SessionLookupRow>(
      `SELECT u.id AS user_id,
              u.organization_id,
              u.full_name,
              u.email,
              u.role,
              (u.password_hash IS NOT NULL) AS has_password,
              u.google_id,
              u.email_verified,
              u.must_change_password,
              u.last_login_at::text AS last_login_at,
              u.created_at::text AS user_created_at,
              o.id AS org_id,
              o.name AS org_name,
              o.slug AS org_slug,
              o.status AS org_status,
              o.plan AS org_plan,
              o.max_employees AS org_max_employees,
              o.created_at::text AS org_created_at,
              o.updated_at::text AS org_updated_at,
              COALESCE(ps.require_email_verification, true) AS require_email_verification,
              COALESCE(ps.announcement_enabled, false) AS announcement_enabled,
              COALESCE(ps.announcement_message, '') AS announcement_message,
              COALESCE(ps.announcement_level, 'info') AS announcement_level,
              COALESCE(ps.updated_at::text, now()::text) AS announcement_updated_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         LEFT JOIN organizations o ON o.id = u.organization_id
         LEFT JOIN platform_settings ps ON ps.id = 1
        WHERE s.token_hash = $1
          AND s.expires_at > now()`,
      [tokenHash],
    );

    const row = rows[0];
    if (!row) {
      throw new HttpError(401, 'Session expired or invalid. Please log in again.');
    }

    const user: AuthUser = {
      id: row.user_id,
      organizationId: row.organization_id,
      fullName: row.full_name,
      email: row.email,
      role: row.role,
      emailVerified: row.email_verified,
      mustChangePassword: row.must_change_password,
      hasPassword: row.has_password,
      authProvider: deriveAuthProvider(row.has_password ? 'set' : null, row.google_id),
      lastLoginAt: row.last_login_at,
      createdAt: row.user_created_at,
    };

    let organization: Organization | null = null;
    if (
      row.org_id &&
      row.org_name &&
      row.org_slug &&
      row.org_status &&
      row.org_plan &&
      row.org_created_at &&
      row.org_updated_at
    ) {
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

    if (user.role === 'org_admin' && organization?.status === 'suspended') {
      throw new HttpError(403, 'This organization account has been suspended. Please contact support.');
    }

    const trimmedMsg = row.announcement_message.trim();
    const announcement: PlatformAnnouncement | null =
      row.announcement_enabled && trimmedMsg
        ? {
            enabled: true,
            message: trimmedMsg,
            level: row.announcement_level,
            updatedAt: row.announcement_updated_at,
          }
        : null;

    req.auth = {
      user,
      organization,
      requireEmailVerification: row.require_email_verification,
      announcement,
    };
    next();
  } catch (err) {
    next(err);
  }
}

export function requireOrg(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth || req.auth.user.role !== 'org_admin' || !req.auth.organization) {
    next(new HttpError(403, 'Organization account required to access this resource'));
    return;
  }
  if (req.auth.requireEmailVerification && !req.auth.user.emailVerified) {
    next(new HttpError(403, 'Please verify your email address before accessing the workspace'));
    return;
  }
  if (req.auth.user.mustChangePassword) {
    next(new HttpError(403, 'Please set a new password before accessing the workspace'));
    return;
  }
  if (req.auth.organization.status === 'pending') {
    next(new HttpError(403, 'Your organization account is awaiting Super Admin approval'));
    return;
  }
  if (req.auth.organization.status !== 'active') {
    next(new HttpError(403, 'Organization account is not active'));
    return;
  }
  next();
}

export function requireSuperAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth || req.auth.user.role !== 'super_admin') {
    next(new HttpError(403, 'Super Admin privileges required'));
    return;
  }
  next();
}

export function getOrgId(req: Request): string {
  const orgId = req.auth?.organization?.id;
  if (!orgId) {
    throw new HttpError(403, 'Organization context is required');
  }
  return orgId;
}
