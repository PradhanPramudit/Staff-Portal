import { readFile } from 'node:fs/promises';
import bcrypt from 'bcryptjs';
import { Pool, types } from 'pg';
import type { PoolClient } from 'pg';
import { config } from './config.js';

// BIGINT (paisa) arrives as a string by default; amounts stay well inside 2^53.
types.setTypeParser(types.builtins.INT8, (value) => {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new Error(`BIGINT ${value} exceeds the safe integer range`);
  return n;
});
// Keep DATE as 'YYYY-MM-DD' instead of a timezone-shifted JS Date.
types.setTypeParser(types.builtins.DATE, (value) => value);

export const pool = new Pool({ connectionString: config.databaseUrl });

const REQUIRED_TABLES = [
  'organizations',
  'users',
  'sessions',
  'auth_tokens',
  'platform_settings',
  'super_admin_audit_logs',
  'employees',
  'attendance',
  'advances',
  'payroll_adjustments',
  'payroll_months',
  'activities',
  'settings',
];

// Resolves for both `tsx src/index.ts` and compiled `dist/index.js` (tsc does not copy .sql files).
const SCHEMA_PATH = new URL('../src/schema.sql', import.meta.url);

/**
 * Applies schema.sql on every start. The script is idempotent and also carries in-place
 * migrations, so existing databases pick up schema changes, not just fresh ones.
 */
export async function initSchema(): Promise<void> {
  const { rows } = await pool.query<{ missing: number }>(
    `SELECT count(*)::int AS missing
       FROM unnest($1::text[]) AS t(name)
      WHERE to_regclass('public.' || t.name) IS NULL`,
    [REQUIRED_TABLES],
  );
  await pool.query(await readFile(SCHEMA_PATH, 'utf8'));
  if ((rows[0]?.missing ?? REQUIRED_TABLES.length) > 0) console.log('Database schema created/upgraded');

  // Seed or sync initial Super Admin account from env (SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD)
  const { rows: adminRows } = await pool.query<{
    id: string;
    email: string;
    password_hash: string | null;
    email_verified: boolean;
  }>(
    `SELECT id, email, password_hash, email_verified
       FROM users
      WHERE role = 'super_admin'
      ORDER BY created_at ASC
      LIMIT 1`,
  );
  const existingAdmin = adminRows[0];
  if (!existingAdmin) {
    const hash = await bcrypt.hash(config.superAdminPassword, 12);
    await pool.query(
      `INSERT INTO users (id, organization_id, full_name, email, password_hash, email_verified, must_change_password, role)
       VALUES ('usr-super-admin', NULL, 'Super Admin', $1, $2, true, false, 'super_admin')
       ON CONFLICT (email) DO NOTHING`,
      [config.superAdminEmail, hash],
    );
    console.log(`Seeded Super Admin account: ${config.superAdminEmail}`);
  } else {
    const emailChanged = existingAdmin.email !== config.superAdminEmail;
    const passwordMatches = existingAdmin.password_hash
      ? await bcrypt.compare(config.superAdminPassword, existingAdmin.password_hash)
      : false;
    if (emailChanged || !passwordMatches || !existingAdmin.email_verified) {
      const nextHash = passwordMatches && existingAdmin.password_hash
        ? existingAdmin.password_hash
        : await bcrypt.hash(config.superAdminPassword, 12);
      await pool.query(
        `UPDATE users
            SET email = $2,
                password_hash = $3,
                email_verified = true,
                must_change_password = false,
                updated_at = now()
          WHERE id = $1`,
        [existingAdmin.id, config.superAdminEmail, nextHash],
      );
      if (emailChanged || !passwordMatches) {
        // Clear stale sessions if credentials were rotated
        await pool.query(`DELETE FROM sessions WHERE user_id = $1`, [existingAdmin.id]);
      }
      console.log(`Synced Super Admin account from env: ${config.superAdminEmail}`);
    }
  }
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
