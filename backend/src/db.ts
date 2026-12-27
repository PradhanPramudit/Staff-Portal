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
  if ((rows[0]?.missing ?? REQUIRED_TABLES.length) > 0) console.log('Database schema created');

  // Seed initial Super Admin account if none exists yet
  const { rows: adminRows } = await pool.query<{ id: string }>(
    `SELECT id FROM users WHERE role = 'super_admin' LIMIT 1`,
  );
  if (adminRows.length === 0) {
    const hash = await bcrypt.hash(config.superAdminPassword, 12);
    await pool.query(
      `INSERT INTO users (id, organization_id, full_name, email, password_hash, role)
       VALUES ('usr-super-admin', NULL, 'Super Admin', $1, $2, 'super_admin')
       ON CONFLICT (email) DO NOTHING`,
      [config.superAdminEmail, hash],
    );
    console.log(`Seeded Super Admin account: ${config.superAdminEmail}`);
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
