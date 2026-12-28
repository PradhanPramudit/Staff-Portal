import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import { pool, withTransaction } from '../db.js';
import { config } from '../config.js';
import { requireRecord, readString, queryString, HttpError } from '../validate.js';
import {
  getRequestSessionTokenHash,
  createSession,
  clearSessionCookie,
} from '../middleware/auth.js';
import {
  isEmailProviderConfigured,
  sendVerificationEmail,
  sendPasswordResetEmail,
} from '../services/mailer.js';
import {
  deriveAuthProvider,
  getPlatformSettings,
  isGoogleOAuthConfigured,
  recordAuditLog,
  toActiveAnnouncement,
} from '../services/platform.js';
import type {
  AuthUser,
  Organization,
  OrganizationPlan,
  OrganizationStatus,
  PublicAuthConfig,
  UserRole,
} from '../types.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OAUTH_STATE_COOKIE = 'sp_oauth_state';
const GOOGLE_ONBOARDING_COOKIE = 'sp_google_onboarding';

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
  if (raw.length > 128) {
    throw new HttpError(400, 'Password must not exceed 128 characters');
  }
  return raw;
}

export function slugifyBusinessName(name: string): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'org';
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base}-${suffix}`;
}

function hashVerificationOtp(userId: string, code: string): string {
  return crypto.createHash('sha256').update(`otp:${userId}:${code}`).digest('hex');
}

function hashResetToken(rawToken: string): string {
  return crypto.createHash('sha256').update(`reset:${rawToken}`).digest('hex');
}

async function issueVerificationOtp(
  userId: string,
  email: string,
  fullName: string,
): Promise<void> {
  const code = String(crypto.randomInt(100000, 1000000));
  const tokenId = `tok-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const tokenHash = hashVerificationOtp(userId, code);

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE auth_tokens
          SET used_at = now()
        WHERE user_id = $1
          AND purpose = 'email_verification'
          AND used_at IS NULL`,
      [userId],
    );
    await client.query(
      `INSERT INTO auth_tokens (id, user_id, purpose, token_hash, expires_at)
       VALUES ($1, $2, 'email_verification', $3, now() + interval '15 minutes')`,
      [tokenId, userId, tokenHash],
    );
  });

  try {
    await sendVerificationEmail(email, fullName, code);
  } catch (err) {
    console.error('[auth] Failed to send verification email:', err);
  }
}

// ============================================================================
// PUBLIC CONFIG (for Login / Signup / Global Banner)
// ============================================================================

export async function getPublicAuthConfig(_req: Request, res: Response): Promise<void> {
  const ps = await getPlatformSettings();
  const payload: PublicAuthConfig = {
    signupMode: ps.signupMode,
    requireEmailVerification: ps.requireEmailVerification,
    googleOAuthEnabled: isGoogleOAuthConfigured(),
    emailProviderConfigured: isEmailProviderConfigured(),
    announcement: toActiveAnnouncement(ps),
  };
  res.json(payload);
}

// ============================================================================
// SIGNUP / LOGIN / LOGOUT / ME
// ============================================================================

interface CreatedUserRow {
  id: string;
  organizationId: string | null;
  fullName: string;
  email: string;
  role: UserRole;
  emailVerified: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export async function signup(req: Request, res: Response): Promise<void> {
  const ps = await getPlatformSettings();
  if (ps.signupMode === 'closed') {
    throw new HttpError(
      403,
      'Public organization signups are currently closed. Please contact the platform administrator.',
    );
  }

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
  const initialOrgStatus: OrganizationStatus = ps.signupMode === 'approval' ? 'pending' : 'active';
  const initialEmailVerified = !ps.requireEmailVerification;

  const { user, organization } = await withTransaction(async (client) => {
    const { rows: orgRows } = await client.query<Organization>(
      `INSERT INTO organizations (id, name, slug, status, plan, max_employees)
       VALUES ($1, $2, $3, $4, 'free', 10)
       RETURNING id, name, slug, status, plan, max_employees AS "maxEmployees",
                 created_at::text AS "createdAt", updated_at::text AS "updatedAt"`,
      [orgId, businessName, slug, initialOrgStatus],
    );
    const createdOrg = orgRows[0]!;

    await client.query(
      `INSERT INTO settings (organization_id, business_name)
       VALUES ($1, $2)`,
      [orgId, businessName],
    );

    const { rows: userRows } = await client.query<CreatedUserRow>(
      `INSERT INTO users (
         id, organization_id, full_name, email, password_hash,
         email_verified, must_change_password, role, last_login_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, false, 'org_admin', now())
       RETURNING id,
                 organization_id AS "organizationId",
                 full_name AS "fullName",
                 email,
                 role,
                 email_verified AS "emailVerified",
                 must_change_password AS "mustChangePassword",
                 last_login_at::text AS "lastLoginAt",
                 created_at::text AS "createdAt"`,
      [userId, orgId, fullName, email, passwordHash, initialEmailVerified],
    );
    const row = userRows[0]!;

    const createdUser: AuthUser = {
      ...row,
      hasPassword: true,
      authProvider: 'local',
    };

    await recordAuditLog({
      db: client,
      actorUserId: createdUser.id,
      actorEmail: createdUser.email,
      action: 'org.signup',
      targetOrgId: createdOrg.id,
      targetOrgName: createdOrg.name,
      details: {
        signupMode: ps.signupMode,
        initialStatus: initialOrgStatus,
        emailVerificationRequired: ps.requireEmailVerification,
      },
      req,
    });

    return { user: createdUser, organization: createdOrg };
  });

  if (ps.requireEmailVerification) {
    await issueVerificationOtp(user.id, user.email, user.fullName);
  }

  await createSession(user.id, res);
  res.status(201).json({
    user,
    organization,
    requireEmailVerification: ps.requireEmailVerification,
    announcement: toActiveAnnouncement(ps),
  });
}

interface LoginRow {
  id: string;
  organization_id: string | null;
  full_name: string;
  email: string;
  password_hash: string | null;
  google_id: string | null;
  email_verified: boolean;
  must_change_password: boolean;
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
    `SELECT u.id, u.organization_id, u.full_name, u.email, u.password_hash, u.google_id,
            u.email_verified, u.must_change_password, u.role,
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

  if (!row.password_hash) {
    throw new HttpError(
      401,
      "This account uses Google Sign-In. Click 'Continue with Google' or use 'Forgot password?' to set a password.",
    );
  }

  const valid = await bcrypt.compare(password, row.password_hash);
  if (!valid) {
    throw new HttpError(401, 'Invalid email or password');
  }

  if (row.role === 'org_admin' && row.org_status === 'suspended') {
    throw new HttpError(403, 'This organization account has been suspended. Please contact support.');
  }

  const ps = await getPlatformSettings();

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
    emailVerified: row.email_verified,
    mustChangePassword: row.must_change_password,
    hasPassword: true,
    authProvider: deriveAuthProvider(row.password_hash, row.google_id),
    lastLoginAt: updatedLogin[0]?.last_login_at ?? row.last_login_at,
    createdAt: row.created_at,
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

  // If email verification is required and user isn't verified yet, ensure a fresh OTP exists
  if (user.role === 'org_admin' && ps.requireEmailVerification && !user.emailVerified) {
    const { rows: recentTokens } = await pool.query<{ id: string }>(
      `SELECT id
         FROM auth_tokens
        WHERE user_id = $1
          AND purpose = 'email_verification'
          AND used_at IS NULL
          AND expires_at > now()
          AND created_at > now() - interval '2 minutes'
        LIMIT 1`,
      [user.id],
    );
    if (recentTokens.length === 0) {
      await issueVerificationOtp(user.id, user.email, user.fullName);
    }
  }

  await createSession(user.id, res);
  res.json({
    user,
    organization,
    requireEmailVerification: ps.requireEmailVerification,
    announcement: toActiveAnnouncement(ps),
  });
}

export async function logout(req: Request, res: Response): Promise<void> {
  const tokenHash = getRequestSessionTokenHash(req);
  if (tokenHash) {
    await pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
  }
  clearSessionCookie(res);
  res.clearCookie(GOOGLE_ONBOARDING_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
  });
  res.status(204).send();
}

export async function me(req: Request, res: Response): Promise<void> {
  if (!req.auth) {
    throw new HttpError(401, 'Authentication required');
  }
  res.json(req.auth);
}

// ============================================================================
// STAGE 1: CHANGE PASSWORD (SELF-SERVICE FOR ORGANIZATIONS)
// ============================================================================

export async function changePassword(req: Request, res: Response): Promise<void> {
  if (!req.auth) {
    throw new HttpError(401, 'Authentication required');
  }
  if (req.auth.user.role === 'super_admin') {
    throw new HttpError(
      400,
      'Super Admin credentials are managed via SUPER_ADMIN_PASSWORD in .env so container restarts stay in sync.',
    );
  }

  const body = requireRecord(req.body);
  const newPassword = validatePassword(readString(body, 'newPassword'));

  const { rows } = await pool.query<{ password_hash: string | null }>(
    'SELECT password_hash FROM users WHERE id = $1',
    [req.auth.user.id],
  );
  const row = rows[0];
  if (!row) {
    throw new HttpError(404, 'User account not found');
  }

  if (row.password_hash !== null) {
    const currentPassword = readString(body, 'currentPassword');
    const matches = await bcrypt.compare(currentPassword, row.password_hash);
    if (!matches) {
      throw new HttpError(400, 'Your current password is incorrect');
    }
    if (currentPassword === newPassword) {
      throw new HttpError(400, 'New password must be different from your current password');
    }
  }

  const nextHash = await bcrypt.hash(newPassword, 12);
  const currentSessionHash = getRequestSessionTokenHash(req);

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE users
          SET password_hash = $2,
              must_change_password = false,
              updated_at = now()
        WHERE id = $1`,
      [req.auth!.user.id, nextHash],
    );

    // Revoke all other sessions across other browsers/devices while keeping current session alive
    if (currentSessionHash) {
      await client.query(
        `DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2`,
        [req.auth!.user.id, currentSessionHash],
      );
    }

    await recordAuditLog({
      db: client,
      actorUserId: req.auth!.user.id,
      actorEmail: req.auth!.user.email,
      action: 'org.password_changed',
      targetOrgId: req.auth!.organization?.id ?? null,
      targetOrgName: req.auth!.organization?.name ?? null,
      details: {
        mode: row.password_hash === null ? 'set_initial_local_password' : 'self_service_change',
      },
      req,
    });
  });

  res.json({ success: true });
}

// ============================================================================
// STAGE 2: EMAIL VERIFICATION (6-DIGIT OTP) & FORGOT / RESET PASSWORD
// ============================================================================

export async function verifyEmail(req: Request, res: Response): Promise<void> {
  if (!req.auth) {
    throw new HttpError(401, 'Authentication required');
  }

  const body = requireRecord(req.body);
  const rawCode = readString(body, 'code').replace(/[\s-]/g, '');
  if (!/^\d{6}$/.test(rawCode)) {
    throw new HttpError(400, 'Please enter a valid 6-digit verification code');
  }

  const tokenHash = hashVerificationOtp(req.auth.user.id, rawCode);

  const { rows } = await pool.query<{ id: string }>(
    `SELECT id
       FROM auth_tokens
      WHERE user_id = $1
        AND purpose = 'email_verification'
        AND token_hash = $2
        AND used_at IS NULL
        AND expires_at > now()
      ORDER BY created_at DESC
      LIMIT 1`,
    [req.auth.user.id, tokenHash],
  );

  const tokenRow = rows[0];
  if (!tokenRow) {
    throw new HttpError(
      400,
      'Invalid or expired verification code. Please check the code or request a new one.',
    );
  }

  await withTransaction(async (client) => {
    await client.query(`UPDATE auth_tokens SET used_at = now() WHERE id = $1`, [tokenRow.id]);
    await client.query(
      `UPDATE users SET email_verified = true, updated_at = now() WHERE id = $1`,
      [req.auth!.user.id],
    );
    await recordAuditLog({
      db: client,
      actorUserId: req.auth!.user.id,
      actorEmail: req.auth!.user.email,
      action: 'org.email_verified_self',
      targetOrgId: req.auth!.organization?.id ?? null,
      targetOrgName: req.auth!.organization?.name ?? null,
      req,
    });
  });

  res.json({ success: true });
}

export async function resendVerification(req: Request, res: Response): Promise<void> {
  if (!req.auth) {
    throw new HttpError(401, 'Authentication required');
  }
  if (req.auth.user.emailVerified) {
    res.json({ success: true, alreadyVerified: true });
    return;
  }

  const { rows: recent } = await pool.query<{ id: string }>(
    `SELECT id
       FROM auth_tokens
      WHERE user_id = $1
        AND purpose = 'email_verification'
        AND created_at > now() - interval '45 seconds'
      LIMIT 1`,
    [req.auth.user.id],
  );
  if (recent.length > 0) {
    throw new HttpError(429, 'Please wait 45 seconds before requesting another verification code.');
  }

  await issueVerificationOtp(req.auth.user.id, req.auth.user.email, req.auth.user.fullName);
  res.json({ success: true });
}

export async function forgotPassword(req: Request, res: Response): Promise<void> {
  const body = requireRecord(req.body);
  const email = normalizeEmail(readString(body, 'email'));

  const genericMessage =
    'If an organization account exists for that email, a password reset link has been sent.';

  const { rows } = await pool.query<{
    id: string;
    full_name: string;
    email: string;
    role: UserRole;
    org_status: OrganizationStatus | null;
  }>(
    `SELECT u.id, u.full_name, u.email, u.role, o.status AS org_status
       FROM users u
       LEFT JOIN organizations o ON o.id = u.organization_id
      WHERE u.email = $1
      LIMIT 1`,
    [email],
  );

  const user = rows[0];
  if (!user || user.role === 'super_admin') {
    res.json({ success: true, message: genericMessage });
    return;
  }
  if (user.org_status === 'suspended') {
    throw new HttpError(
      403,
      'This organization account has been suspended. Password reset is blocked — please contact support.',
    );
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenId = `tok-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const tokenHash = hashResetToken(rawToken);

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE auth_tokens
          SET used_at = now()
        WHERE user_id = $1
          AND purpose = 'password_reset'
          AND used_at IS NULL`,
      [user.id],
    );
    await client.query(
      `INSERT INTO auth_tokens (id, user_id, purpose, token_hash, expires_at)
       VALUES ($1, $2, 'password_reset', $3, now() + interval '30 minutes')`,
      [tokenId, user.id, tokenHash],
    );
  });

  const resetUrl = `${config.appBaseUrl}/#/reset-password?token=${encodeURIComponent(rawToken)}`;
  try {
    await sendPasswordResetEmail(user.email, user.full_name, resetUrl);
  } catch (err) {
    console.error('[auth] Failed to send password reset email:', err);
  }

  res.json({ success: true, message: genericMessage });
}

export async function resetPassword(req: Request, res: Response): Promise<void> {
  const body = requireRecord(req.body);
  const rawToken = readString(body, 'token');
  const newPassword = validatePassword(readString(body, 'newPassword'));
  const tokenHash = hashResetToken(rawToken);

  const { rows } = await pool.query<{
    token_id: string;
    user_id: string;
    email: string;
    password_hash: string | null;
    role: UserRole;
    org_id: string | null;
    org_name: string | null;
    org_status: OrganizationStatus | null;
  }>(
    `SELECT t.id AS token_id, t.user_id, u.email, u.password_hash, u.role,
            o.id AS org_id, o.name AS org_name, o.status AS org_status
       FROM auth_tokens t
       JOIN users u ON u.id = t.user_id
       LEFT JOIN organizations o ON o.id = u.organization_id
      WHERE t.purpose = 'password_reset'
        AND t.token_hash = $1
        AND t.used_at IS NULL
        AND t.expires_at > now()
      LIMIT 1`,
    [tokenHash],
  );

  const match = rows[0];
  if (!match || match.role === 'super_admin') {
    throw new HttpError(
      400,
      'This password reset link is invalid or has expired. Please request a new reset link.',
    );
  }
  if (match.org_status === 'suspended') {
    throw new HttpError(403, 'This organization account has been suspended. Please contact support.');
  }
  if (match.password_hash) {
    const isSameAsOld = await bcrypt.compare(newPassword, match.password_hash);
    if (isSameAsOld) {
      throw new HttpError(400, 'Your new password cannot be the same as your previous password.');
    }
  }

  const nextHash = await bcrypt.hash(newPassword, 12);

  await withTransaction(async (client) => {
    await client.query(`UPDATE auth_tokens SET used_at = now() WHERE id = $1`, [match.token_id]);
    await client.query(
      `UPDATE users
          SET password_hash = $2,
              email_verified = true,
              must_change_password = false,
              updated_at = now()
        WHERE id = $1`,
      [match.user_id, nextHash],
    );
    await client.query(`DELETE FROM sessions WHERE user_id = $1`, [match.user_id]);
    await recordAuditLog({
      db: client,
      actorUserId: match.user_id,
      actorEmail: match.email,
      action: 'org.password_reset_self',
      targetOrgId: match.org_id,
      targetOrgName: match.org_name,
      req,
    });
  });

  res.json({ success: true });
}

// ============================================================================
// STAGE 3: GOOGLE OAUTH 2.0 ("CONTINUE WITH GOOGLE")
// ============================================================================

interface GoogleOnboardingPayload {
  googleId: string;
  email: string;
  fullName: string;
  exp: number;
}

function signPayload(payload: GoogleOnboardingPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', config.authSecret)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyPayload(token: string): GoogleOnboardingPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', config.authSecret)
    .update(encoded)
    .digest('base64url');

  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as GoogleOnboardingPayload;
    if (
      typeof parsed.googleId !== 'string' ||
      typeof parsed.email !== 'string' ||
      typeof parsed.fullName !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function redirectToFrontendHash(res: Response, hashPath: string): void {
  // If APP_BASE_URL points to a separate Vite dev server (:5173), use it; otherwise relative /#/... stays on current host.
  const base = config.appBaseUrl.includes(':5173') ? config.appBaseUrl : '';
  const cleanHash = hashPath.startsWith('/') ? hashPath : `/${hashPath}`;
  res.redirect(`${base}/#${cleanHash}`);
}

export async function googleAuthStart(_req: Request, res: Response): Promise<void> {
  if (!config.googleClientId || !config.googleClientSecret) {
    redirectToFrontendHash(
      res,
      `/login?error=${encodeURIComponent(
        'Google Sign-In is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.',
      )}`,
    );
    return;
  }

  const state = crypto.randomBytes(24).toString('hex');
  res.cookie(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    maxAge: 10 * 60 * 1000,
    path: '/',
  });

  const params = new URLSearchParams({
    client_id: config.googleClientId,
    redirect_uri: config.googleRedirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });

  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
}

interface GoogleTokenResponse {
  access_token?: string;
  error?: string;
}

interface GoogleUserInfoResponse {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
}

export async function googleAuthCallback(req: Request, res: Response): Promise<void> {
  const cookieState =
    typeof req.cookies?.[OAUTH_STATE_COOKIE] === 'string'
      ? (req.cookies[OAUTH_STATE_COOKIE] as string)
      : '';

  res.clearCookie(OAUTH_STATE_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
  });

  const oauthError = queryString(req.query['error'], 'error');
  if (oauthError) {
    redirectToFrontendHash(
      res,
      `/login?error=${encodeURIComponent('Google sign-in was cancelled.')}`,
    );
    return;
  }

  if (!config.googleClientId || !config.googleClientSecret) {
    redirectToFrontendHash(
      res,
      `/login?error=${encodeURIComponent('Google Sign-In is not configured on this server.')}`,
    );
    return;
  }

  const state = queryString(req.query['state'], 'state') ?? '';
  const code = queryString(req.query['code'], 'code') ?? '';

  const stateBufA = Buffer.from(state, 'utf8');
  const stateBufB = Buffer.from(cookieState, 'utf8');
  if (
    !state ||
    !cookieState ||
    stateBufA.length !== stateBufB.length ||
    !crypto.timingSafeEqual(stateBufA, stateBufB)
  ) {
    redirectToFrontendHash(
      res,
      `/login?error=${encodeURIComponent('Invalid OAuth state. Please try signing in again.')}`,
    );
    return;
  }

  if (!code) {
    redirectToFrontendHash(
      res,
      `/login?error=${encodeURIComponent('Missing authorization code from Google.')}`,
    );
    return;
  }

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: config.googleClientId,
        client_secret: config.googleClientSecret,
        redirect_uri: config.googleRedirectUri,
        grant_type: 'authorization_code',
      }).toString(),
    });

    if (!tokenRes.ok) {
      const errBody = await tokenRes.text();
      console.error('[google-oauth] Token exchange failed:', errBody);
      redirectToFrontendHash(
        res,
        `/login?error=${encodeURIComponent('Failed to verify Google authorization code.')}`,
      );
      return;
    }

    const tokenData = (await tokenRes.json()) as GoogleTokenResponse;
    if (!tokenData.access_token) {
      redirectToFrontendHash(
        res,
        `/login?error=${encodeURIComponent('Google did not return an access token.')}`,
      );
      return;
    }

    const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    if (!profileRes.ok) {
      redirectToFrontendHash(
        res,
        `/login?error=${encodeURIComponent('Failed to fetch verified profile from Google.')}`,
      );
      return;
    }

    const profile = (await profileRes.json()) as GoogleUserInfoResponse;
    if (!profile.sub || !profile.email || profile.email_verified !== true) {
      redirectToFrontendHash(
        res,
        `/login?error=${encodeURIComponent('A verified Google email address is required.')}`,
      );
      return;
    }

    const normalizedEmail = profile.email.trim().toLowerCase();
    const displayName = (profile.name ?? normalizedEmail.split('@')[0] ?? 'Owner').trim();

    const { rows } = await pool.query<{
      id: string;
      role: UserRole;
      google_id: string | null;
      org_status: OrganizationStatus | null;
    }>(
      `SELECT u.id, u.role, u.google_id, o.status AS org_status
         FROM users u
         LEFT JOIN organizations o ON o.id = u.organization_id
        WHERE u.google_id = $1 OR u.email = $2
        ORDER BY (u.google_id = $1) DESC
        LIMIT 1`,
      [profile.sub, normalizedEmail],
    );

    const existing = rows[0];
    if (existing) {
      if (existing.role === 'org_admin' && existing.org_status === 'suspended') {
        redirectToFrontendHash(
          res,
          `/login?error=${encodeURIComponent(
            'This organization account has been suspended. Please contact support.',
          )}`,
        );
        return;
      }

      await pool.query(
        `UPDATE users
            SET google_id = COALESCE(google_id, $2),
                email_verified = true,
                last_login_at = now(),
                updated_at = now()
          WHERE id = $1`,
        [existing.id, profile.sub],
      );

      await createSession(existing.id, res);
      redirectToFrontendHash(res, existing.role === 'super_admin' ? '/super-admin' : '/');
      return;
    }

    // New user via Google OAuth -> check signup gate, then prompt for Business Name
    const ps = await getPlatformSettings();
    if (ps.signupMode === 'closed') {
      redirectToFrontendHash(
        res,
        `/login?error=${encodeURIComponent(
          'Public organization signups are currently closed. Please contact the platform administrator.',
        )}`,
      );
      return;
    }

    const onboardingToken = signPayload({
      googleId: profile.sub,
      email: normalizedEmail,
      fullName: displayName,
      exp: Date.now() + 10 * 60 * 1000,
    });

    res.cookie(GOOGLE_ONBOARDING_COOKIE, onboardingToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.cookieSecure,
      maxAge: 10 * 60 * 1000,
      path: '/',
    });

    redirectToFrontendHash(res, '/complete-signup');
  } catch (err) {
    console.error('[google-oauth] Unexpected error:', err);
    redirectToFrontendHash(
      res,
      `/login?error=${encodeURIComponent('Google sign-in encountered an unexpected error.')}`,
    );
  }
}

export async function googleAuthPending(req: Request, res: Response): Promise<void> {
  const raw =
    typeof req.cookies?.[GOOGLE_ONBOARDING_COOKIE] === 'string'
      ? (req.cookies[GOOGLE_ONBOARDING_COOKIE] as string)
      : '';
  const payload = raw ? verifyPayload(raw) : null;
  if (!payload) {
    throw new HttpError(401, 'Google sign-up session expired. Please sign in with Google again.');
  }
  res.json({ email: payload.email, fullName: payload.fullName });
}

export async function googleAuthComplete(req: Request, res: Response): Promise<void> {
  const raw =
    typeof req.cookies?.[GOOGLE_ONBOARDING_COOKIE] === 'string'
      ? (req.cookies[GOOGLE_ONBOARDING_COOKIE] as string)
      : '';
  const payload = raw ? verifyPayload(raw) : null;
  if (!payload) {
    throw new HttpError(401, 'Google sign-up session expired. Please sign in with Google again.');
  }

  const ps = await getPlatformSettings();
  if (ps.signupMode === 'closed') {
    throw new HttpError(403, 'Public organization signups are currently closed.');
  }

  const body = requireRecord(req.body);
  const businessName = readString(body, 'businessName');
  const fullName = readString(body, 'fullName', payload.fullName);

  const { rows: existingUser } = await pool.query<{ id: string }>(
    'SELECT id FROM users WHERE email = $1 OR google_id = $2 LIMIT 1',
    [payload.email, payload.googleId],
  );
  if (existingUser.length > 0) {
    throw new HttpError(409, 'An account for this Google email already exists. Please sign in instead.');
  }

  const orgId = `org-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const userId = `usr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const slug = slugifyBusinessName(businessName);
  const initialOrgStatus: OrganizationStatus = ps.signupMode === 'approval' ? 'pending' : 'active';

  const { user, organization } = await withTransaction(async (client) => {
    const { rows: orgRows } = await client.query<Organization>(
      `INSERT INTO organizations (id, name, slug, status, plan, max_employees)
       VALUES ($1, $2, $3, $4, 'free', 10)
       RETURNING id, name, slug, status, plan, max_employees AS "maxEmployees",
                 created_at::text AS "createdAt", updated_at::text AS "updatedAt"`,
      [orgId, businessName, slug, initialOrgStatus],
    );
    const createdOrg = orgRows[0]!;

    await client.query(
      `INSERT INTO settings (organization_id, business_name)
       VALUES ($1, $2)`,
      [orgId, businessName],
    );

    const { rows: userRows } = await client.query<CreatedUserRow>(
      `INSERT INTO users (
         id, organization_id, full_name, email, password_hash, google_id,
         email_verified, must_change_password, role, last_login_at
       )
       VALUES ($1, $2, $3, $4, NULL, $5, true, false, 'org_admin', now())
       RETURNING id,
                 organization_id AS "organizationId",
                 full_name AS "fullName",
                 email,
                 role,
                 email_verified AS "emailVerified",
                 must_change_password AS "mustChangePassword",
                 last_login_at::text AS "lastLoginAt",
                 created_at::text AS "createdAt"`,
      [userId, orgId, fullName, payload.email, payload.googleId],
    );
    const row = userRows[0]!;

    const createdUser: AuthUser = {
      ...row,
      hasPassword: false,
      authProvider: 'google',
    };

    await recordAuditLog({
      db: client,
      actorUserId: createdUser.id,
      actorEmail: createdUser.email,
      action: 'org.signup_google',
      targetOrgId: createdOrg.id,
      targetOrgName: createdOrg.name,
      details: {
        signupMode: ps.signupMode,
        initialStatus: initialOrgStatus,
      },
      req,
    });

    return { user: createdUser, organization: createdOrg };
  });

  res.clearCookie(GOOGLE_ONBOARDING_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
  });

  await createSession(user.id, res);
  res.status(201).json({
    user,
    organization,
    requireEmailVerification: ps.requireEmailVerification,
    announcement: toActiveAnnouncement(ps),
  });
}
