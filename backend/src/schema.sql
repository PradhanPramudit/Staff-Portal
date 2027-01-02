-- Staff Portal schema (multi-organization + full auth & platform controls).
-- Idempotent: safe to run more than once on fresh or existing databases.
-- Money is integer paisa (BIGINT). Dates are DATE; months are 'YYYY-MM'.

-- ============================================================================
-- ORGANIZATIONS, USERS, SESSIONS, TOKENS & PLATFORM CONTROLS
-- ============================================================================

CREATE TABLE IF NOT EXISTS organizations (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  slug           TEXT UNIQUE NOT NULL,
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'suspended')),
  plan           TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'pro', 'enterprise')),
  max_employees  INT DEFAULT 10 CHECK (max_employees IS NULL OR max_employees > 0),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id                    TEXT PRIMARY KEY,
  organization_id       TEXT REFERENCES organizations(id) ON DELETE CASCADE,
  full_name             TEXT NOT NULL,
  email                 TEXT UNIQUE NOT NULL,
  password_hash         TEXT,
  google_id             TEXT,
  email_verified        BOOLEAN NOT NULL DEFAULT false,
  must_change_password  BOOLEAN NOT NULL DEFAULT false,
  role                  TEXT NOT NULL CHECK (role IN ('super_admin', 'org_admin')),
  last_login_at         TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS users_org_idx ON users (organization_id);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS auth_tokens (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose     TEXT NOT NULL CHECK (purpose IN ('email_verification', 'password_reset')),
  token_hash  TEXT NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_tokens_user_purpose_idx ON auth_tokens (user_id, purpose);
CREATE INDEX IF NOT EXISTS auth_tokens_hash_idx ON auth_tokens (token_hash);

CREATE TABLE IF NOT EXISTS platform_settings (
  id                          INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  signup_mode                 TEXT NOT NULL DEFAULT 'open' CHECK (signup_mode IN ('open', 'approval', 'closed')),
  require_email_verification  BOOLEAN NOT NULL DEFAULT true,
  announcement_enabled        BOOLEAN NOT NULL DEFAULT false,
  announcement_message        TEXT NOT NULL DEFAULT '',
  announcement_level          TEXT NOT NULL DEFAULT 'info' CHECK (announcement_level IN ('info', 'warning', 'critical')),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO platform_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS super_admin_audit_logs (
  id               TEXT PRIMARY KEY,
  actor_user_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
  actor_email      TEXT NOT NULL,
  action           TEXT NOT NULL,
  target_org_id    TEXT,
  target_org_name  TEXT,
  details          JSONB,
  ip_address       TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS super_admin_audit_logs_created_idx ON super_admin_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS super_admin_audit_logs_org_idx ON super_admin_audit_logs (target_org_id);

-- ============================================================================
-- TENANT-SCOPED DOMAIN TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS employees (
  id               TEXT PRIMARY KEY,
  organization_id  TEXT NOT NULL DEFAULT 'org-default' REFERENCES organizations(id) ON DELETE CASCADE,
  full_name        TEXT NOT NULL,
  phone            TEXT NOT NULL DEFAULT '',
  department       TEXT NOT NULL DEFAULT '',
  role             TEXT NOT NULL DEFAULT '',
  base_salary      BIGINT NOT NULL CHECK (base_salary >= 0),
  joining_date     DATE NOT NULL,
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  archived_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS attendance (
  id               SERIAL PRIMARY KEY,
  organization_id  TEXT NOT NULL DEFAULT 'org-default' REFERENCES organizations(id) ON DELETE CASCADE,
  employee_id      TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  date             DATE NOT NULL,
  status           TEXT NOT NULL CHECK (status IN ('present', 'absent', 'half_day', 'paid_leave', 'holiday')),
  note             TEXT,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (employee_id, date)
);
CREATE INDEX IF NOT EXISTS attendance_date_idx ON attendance (date);

CREATE TABLE IF NOT EXISTS advances (
  id                    TEXT PRIMARY KEY,
  organization_id       TEXT NOT NULL DEFAULT 'org-default' REFERENCES organizations(id) ON DELETE CASCADE,
  employee_id           TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  date                  DATE NOT NULL,
  amount                BIGINT NOT NULL CHECK (amount > 0),
  note                  TEXT NOT NULL DEFAULT '',
  status                TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'deducted', 'rejected')),
  installments          INT NOT NULL DEFAULT 1 CHECK (installments >= 1),
  recovery_start_month  VARCHAR(7) NOT NULL CHECK (recovery_start_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  recovered             BIGINT NOT NULL DEFAULT 0 CHECK (recovered >= 0),
  over_cap              BOOLEAN NOT NULL DEFAULT false,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS advances_employee_idx ON advances (employee_id);

CREATE TABLE IF NOT EXISTS payroll_adjustments (
  organization_id   TEXT NOT NULL DEFAULT 'org-default' REFERENCES organizations(id) ON DELETE CASCADE,
  employee_id       TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  month             VARCHAR(7) NOT NULL CHECK (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  bonus             BIGINT NOT NULL DEFAULT 0 CHECK (bonus >= 0),
  other_deductions  BIGINT NOT NULL DEFAULT 0 CHECK (other_deductions >= 0),
  note              TEXT,
  PRIMARY KEY (employee_id, month)
);

CREATE TABLE IF NOT EXISTS payroll_months (
  organization_id  TEXT NOT NULL DEFAULT 'org-default' REFERENCES organizations(id) ON DELETE CASCADE,
  month            VARCHAR(7) NOT NULL CHECK (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  finalized        BOOLEAN NOT NULL DEFAULT false,
  finalized_at     TIMESTAMPTZ,
  finalized_by     TEXT,
  rows             JSONB,
  PRIMARY KEY (organization_id, month)
);

CREATE TABLE IF NOT EXISTS activities (
  id               TEXT PRIMARY KEY,
  organization_id  TEXT NOT NULL DEFAULT 'org-default' REFERENCES organizations(id) ON DELETE CASCADE,
  at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  type             TEXT NOT NULL,
  message          TEXT NOT NULL,
  meta             JSONB
);
CREATE INDEX IF NOT EXISTS activities_at_idx ON activities (at DESC);

CREATE TABLE IF NOT EXISTS settings (
  organization_id      TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  business_name        TEXT NOT NULL DEFAULT 'Himalayan Enterprises',
  currency_symbol      TEXT NOT NULL DEFAULT 'Rs.',
  number_format        TEXT NOT NULL DEFAULT 'indian' CHECK (number_format IN ('indian', 'international')),
  divisor_mode         TEXT NOT NULL DEFAULT '30' CHECK (divisor_mode IN ('30', 'month_days', 'custom')),
  divisor_custom       INT NOT NULL DEFAULT 30 CHECK (divisor_custom > 0),
  -- 0 = Sunday … 6 = Saturday; NULL = no weekly off (every day is a working day)
  weekly_off           INT DEFAULT 6 CONSTRAINT settings_weekly_off_check CHECK (weekly_off IS NULL OR (weekly_off BETWEEN 0 AND 6)),
  theme                TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('system', 'light', 'dark')),
  max_advance_percent  INT NOT NULL DEFAULT 100 CHECK (max_advance_percent BETWEEN 1 AND 200)
);

-- ============================================================================
-- IDEMPOTENT MIGRATIONS FOR EXISTING DATABASES
-- ============================================================================

-- 1. Relax weekly_off NOT NULL on legacy databases
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = current_schema()
       AND table_name = 'settings'
       AND column_name = 'weekly_off'
       AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE settings ALTER COLUMN weekly_off DROP NOT NULL;
    ALTER TABLE settings DROP CONSTRAINT IF EXISTS settings_weekly_off_check;
    ALTER TABLE settings ADD CONSTRAINT settings_weekly_off_check
      CHECK (weekly_off IS NULL OR (weekly_off BETWEEN 0 AND 6));
  END IF;
END $$;

-- 2. Add max_advance_percent & over_cap if missing
ALTER TABLE settings ADD COLUMN IF NOT EXISTS max_advance_percent INT NOT NULL DEFAULT 100 CHECK (max_advance_percent BETWEEN 1 AND 200);
ALTER TABLE advances ADD COLUMN IF NOT EXISTS over_cap BOOLEAN NOT NULL DEFAULT false;

-- 3. Add organization_id column to legacy domain tables (only seed org-default if migrating a legacy single-org DB)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = current_schema()
       AND table_name = 'employees'
       AND column_name = 'organization_id'
  ) THEN
    INSERT INTO organizations (id, name, slug, status, plan, max_employees)
    VALUES ('org-default', 'Himalayan Enterprises', 'default', 'active', 'pro', 50)
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;

ALTER TABLE employees ADD COLUMN IF NOT EXISTS organization_id TEXT NOT NULL DEFAULT 'org-default' REFERENCES organizations(id) ON DELETE CASCADE;
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS organization_id TEXT NOT NULL DEFAULT 'org-default' REFERENCES organizations(id) ON DELETE CASCADE;
ALTER TABLE advances ADD COLUMN IF NOT EXISTS organization_id TEXT NOT NULL DEFAULT 'org-default' REFERENCES organizations(id) ON DELETE CASCADE;
ALTER TABLE payroll_adjustments ADD COLUMN IF NOT EXISTS organization_id TEXT NOT NULL DEFAULT 'org-default' REFERENCES organizations(id) ON DELETE CASCADE;
ALTER TABLE payroll_months ADD COLUMN IF NOT EXISTS organization_id TEXT NOT NULL DEFAULT 'org-default' REFERENCES organizations(id) ON DELETE CASCADE;
ALTER TABLE activities ADD COLUMN IF NOT EXISTS organization_id TEXT NOT NULL DEFAULT 'org-default' REFERENCES organizations(id) ON DELETE CASCADE;

-- 4. Migrate payroll_months PK from (month) -> (organization_id, month) if needed
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON tc.constraint_name = kcu.constraint_name
       AND tc.table_schema = kcu.table_schema
     WHERE tc.table_schema = current_schema()
       AND tc.table_name = 'payroll_months'
       AND tc.constraint_type = 'PRIMARY KEY'
     GROUP BY tc.constraint_name
    HAVING COUNT(*) = 1
  ) THEN
    ALTER TABLE payroll_months DROP CONSTRAINT payroll_months_pkey;
    ALTER TABLE payroll_months ADD PRIMARY KEY (organization_id, month);
  END IF;
END $$;

-- 5. Migrate legacy settings table (id = 1) -> keyed by organization_id
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = current_schema()
       AND table_name = 'settings'
       AND column_name = 'organization_id'
  ) THEN
    ALTER TABLE settings ADD COLUMN organization_id TEXT NOT NULL DEFAULT 'org-default' REFERENCES organizations(id) ON DELETE CASCADE;
    ALTER TABLE settings DROP CONSTRAINT IF EXISTS settings_pkey;
    ALTER TABLE settings DROP CONSTRAINT IF EXISTS settings_id_check;
    ALTER TABLE settings DROP COLUMN IF EXISTS id;
    ALTER TABLE settings ADD PRIMARY KEY (organization_id);
  END IF;
END $$;

-- 6. Upgrade organizations.status check constraint to allow 'pending' (for approval-gated signups)
ALTER TABLE organizations DROP CONSTRAINT IF EXISTS organizations_status_check;
ALTER TABLE organizations ADD CONSTRAINT organizations_status_check
  CHECK (status IN ('active', 'pending', 'suspended'));

-- 7. Upgrade users table for Stage 1-3 Auth (nullable password_hash for OAuth, email_verified, must_change_password, google_id)
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = current_schema()
       AND table_name = 'users'
       AND column_name = 'email_verified'
  ) THEN
    -- Existing accounts created before Stage 2 stay verified; new signups default to false
    ALTER TABLE users ADD COLUMN email_verified BOOLEAN NOT NULL DEFAULT true;
    ALTER TABLE users ALTER COLUMN email_verified SET DEFAULT false;
  END IF;
END $$;

ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_google_id_idx ON users (google_id) WHERE google_id IS NOT NULL;

-- Ensure default org has a settings row only if org-default exists
INSERT INTO settings (organization_id)
SELECT id FROM organizations WHERE id = 'org-default'
ON CONFLICT (organization_id) DO NOTHING;

-- Tenant-scoping indexes
CREATE INDEX IF NOT EXISTS employees_org_idx ON employees (organization_id);
CREATE INDEX IF NOT EXISTS attendance_org_date_idx ON attendance (organization_id, date);
CREATE INDEX IF NOT EXISTS advances_org_idx ON advances (organization_id);
CREATE INDEX IF NOT EXISTS payroll_adjustments_org_idx ON payroll_adjustments (organization_id, month);
CREATE INDEX IF NOT EXISTS activities_org_at_idx ON activities (organization_id, at DESC);
