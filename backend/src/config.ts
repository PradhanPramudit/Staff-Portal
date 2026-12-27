import 'dotenv/config';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

const port = Number(process.env['PORT'] ?? '5000');
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error(`PORT must be an integer between 1 and 65535, got "${process.env['PORT']}"`);
}

const superAdminEmail = (process.env['SUPER_ADMIN_EMAIL'] ?? 'admin@staffportal.local').trim().toLowerCase();
const superAdminPassword = (process.env['SUPER_ADMIN_PASSWORD'] ?? 'Admin@12345').trim();
if (!process.env['SUPER_ADMIN_PASSWORD']) {
  console.warn('[config] SUPER_ADMIN_PASSWORD not set — using local dev default. Set SUPER_ADMIN_PASSWORD in production!');
}

const cookieSecureEnv = process.env['COOKIE_SECURE'];
const cookieSecure =
  cookieSecureEnv !== undefined
    ? cookieSecureEnv.toLowerCase() === 'true'
    : process.env['NODE_ENV'] === 'production';

export const config = {
  port,
  databaseUrl: required('DATABASE_URL'),
  superAdminEmail,
  superAdminPassword,
  cookieSecure,
};
