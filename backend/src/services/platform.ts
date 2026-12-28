import crypto from 'node:crypto';
import type { Request } from 'express';
import type { Pool, PoolClient } from 'pg';
import { pool } from '../db.js';
import { config } from '../config.js';
import { getClientIp } from '../middleware/rateLimit.js';
import { getEmailProvider } from './mailer.js';
import type {
  AnnouncementLevel,
  AuthProviderType,
  PlatformAnnouncement,
  PlatformSettings,
  SignupMode,
} from '../types.js';

type Queryable = Pool | PoolClient;

interface PlatformSettingsRow {
  signup_mode: SignupMode;
  require_email_verification: boolean;
  announcement_enabled: boolean;
  announcement_message: string;
  announcement_level: AnnouncementLevel;
  updated_at: string;
}

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(config.googleClientId && config.googleClientSecret);
}

export function deriveAuthProvider(
  passwordHash: string | null,
  googleId: string | null,
): AuthProviderType {
  if (passwordHash && googleId) return 'both';
  if (googleId) return 'google';
  return 'local';
}

export async function getPlatformSettings(db: Queryable = pool): Promise<PlatformSettings> {
  const { rows } = await db.query<PlatformSettingsRow>(
    `SELECT signup_mode,
            require_email_verification,
            announcement_enabled,
            announcement_message,
            announcement_level,
            updated_at::text AS updated_at
       FROM platform_settings
      WHERE id = 1`,
  );

  const row = rows[0];
  return {
    signupMode: row?.signup_mode ?? 'open',
    requireEmailVerification: row?.require_email_verification ?? true,
    announcementEnabled: row?.announcement_enabled ?? false,
    announcementMessage: row?.announcement_message ?? '',
    announcementLevel: row?.announcement_level ?? 'info',
    updatedAt: row?.updated_at ?? new Date().toISOString(),
    emailProvider: getEmailProvider(),
    googleOAuthConfigured: isGoogleOAuthConfigured(),
  };
}

export function toActiveAnnouncement(ps: PlatformSettings): PlatformAnnouncement | null {
  if (!ps.announcementEnabled || !ps.announcementMessage.trim()) {
    return null;
  }
  return {
    enabled: true,
    message: ps.announcementMessage.trim(),
    level: ps.announcementLevel,
    updatedAt: ps.updatedAt,
  };
}

export interface AuditLogInput {
  db?: Queryable;
  actorUserId?: string | null;
  actorEmail: string;
  action: string;
  targetOrgId?: string | null;
  targetOrgName?: string | null;
  details?: Record<string, unknown> | null;
  req?: Request;
}

export async function recordAuditLog(input: AuditLogInput): Promise<void> {
  const db = input.db ?? pool;
  const id = `aud-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const ip = input.req ? getClientIp(input.req) : null;

  await db.query(
    `INSERT INTO super_admin_audit_logs (
       id, actor_user_id, actor_email, action, target_org_id, target_org_name, details, ip_address
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      id,
      input.actorUserId ?? null,
      input.actorEmail,
      input.action,
      input.targetOrgId ?? null,
      input.targetOrgName ?? null,
      input.details ? JSON.stringify(input.details) : null,
      ip,
    ],
  );
}
