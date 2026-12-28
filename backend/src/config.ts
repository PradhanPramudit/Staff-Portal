import crypto from 'node:crypto';
import 'dotenv/config';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

function optionalTrimmed(name: string): string | null {
  const raw = process.env[name];
  if (!raw) return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

const port = Number(process.env['PORT'] ?? '5000');
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error(`PORT must be an integer between 1 and 65535, got "${process.env['PORT']}"`);
}

const databaseUrl = required('DATABASE_URL');

const superAdminEmail = (process.env['SUPER_ADMIN_EMAIL'] ?? 'admin@staffportal.local').trim().toLowerCase();
const superAdminPassword = (process.env['SUPER_ADMIN_PASSWORD'] ?? 'Admin@12345').trim();
if (!process.env['SUPER_ADMIN_PASSWORD']) {
  console.warn('[config] SUPER_ADMIN_PASSWORD not set — using local dev default. Set SUPER_ADMIN_PASSWORD in production!');
}

const cookieSecureEnv = process.env['COOKIE_SECURE'];
const cookieSecure =
  cookieSecureEnv !== undefined
    ? cookieSecureEnv.trim().toLowerCase() === 'true'
    : process.env['NODE_ENV'] === 'production';

const appBaseUrl = (process.env['APP_BASE_URL'] ?? 'http://127.0.0.1:8080').trim().replace(/\/+$/, '');

// Stage 2: Transactional Email (Resend or Brevo HTTP API, falls back to console logs in dev)
const resendApiKey = optionalTrimmed('RESEND_API_KEY');
const brevoApiKey = optionalTrimmed('BREVO_API_KEY');
const emailFrom = (process.env['EMAIL_FROM'] ?? 'Staff Portal <noreply@pramuditpradhan.com.np>').trim();

// Stage 3: Google OAuth 2.0
const googleClientId = optionalTrimmed('GOOGLE_CLIENT_ID');
const googleClientSecret = optionalTrimmed('GOOGLE_CLIENT_SECRET');
const googleRedirectUri =
  optionalTrimmed('GOOGLE_REDIRECT_URI') ?? `${appBaseUrl}/api/auth/google/callback`;

// HMAC secret for short-lived OAuth state & onboarding cookies
const authSecret =
  optionalTrimmed('AUTH_SECRET') ??
  crypto.createHash('sha256').update(`sp-auth-secret:${databaseUrl}:${superAdminEmail}`).digest('hex');

export const config = {
  port,
  databaseUrl,
  superAdminEmail,
  superAdminPassword,
  cookieSecure,
  appBaseUrl,
  resendApiKey,
  brevoApiKey,
  emailFrom,
  googleClientId,
  googleClientSecret,
  googleRedirectUri,
  authSecret,
};
