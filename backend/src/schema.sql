-- Staff Portal schema. Idempotent: safe to run more than once.
-- Money is integer paisa (BIGINT). Dates are DATE; months are 'YYYY-MM'.

CREATE TABLE IF NOT EXISTS employees (
  id            TEXT PRIMARY KEY,
  full_name     TEXT NOT NULL,
  phone         TEXT NOT NULL DEFAULT '',
  department    TEXT NOT NULL DEFAULT '',
  role          TEXT NOT NULL DEFAULT '',
  base_salary   BIGINT NOT NULL CHECK (base_salary >= 0),
  joining_date  DATE NOT NULL,
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  archived_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS attendance (
  id           SERIAL PRIMARY KEY,
  employee_id  TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  date         DATE NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('present', 'absent', 'half_day', 'paid_leave', 'holiday')),
  note         TEXT,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (employee_id, date)
);
CREATE INDEX IF NOT EXISTS attendance_date_idx ON attendance (date);

CREATE TABLE IF NOT EXISTS advances (
  id                    TEXT PRIMARY KEY,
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
  employee_id       TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  month             VARCHAR(7) NOT NULL CHECK (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  bonus             BIGINT NOT NULL DEFAULT 0 CHECK (bonus >= 0),
  other_deductions  BIGINT NOT NULL DEFAULT 0 CHECK (other_deductions >= 0),
  note              TEXT,
  PRIMARY KEY (employee_id, month)
);

CREATE TABLE IF NOT EXISTS payroll_months (
  month         VARCHAR(7) PRIMARY KEY CHECK (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  finalized     BOOLEAN NOT NULL DEFAULT false,
  finalized_at  TIMESTAMPTZ,
  finalized_by  TEXT,
  rows          JSONB
);

CREATE TABLE IF NOT EXISTS activities (
  id        TEXT PRIMARY KEY,
  at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  type      TEXT NOT NULL,
  message   TEXT NOT NULL,
  meta      JSONB
);
CREATE INDEX IF NOT EXISTS activities_at_idx ON activities (at DESC);

CREATE TABLE IF NOT EXISTS settings (
  id               INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  business_name    TEXT NOT NULL DEFAULT 'Himalayan Enterprises',
  currency_symbol  TEXT NOT NULL DEFAULT 'Rs.',
  number_format    TEXT NOT NULL DEFAULT 'indian' CHECK (number_format IN ('indian', 'international')),
  divisor_mode     TEXT NOT NULL DEFAULT '30' CHECK (divisor_mode IN ('30', 'month_days', 'custom')),
  divisor_custom   INT NOT NULL DEFAULT 30 CHECK (divisor_custom > 0),
  -- 0 = Sunday … 6 = Saturday; NULL = no weekly off (every day is a working day)
  weekly_off       INT DEFAULT 6 CONSTRAINT settings_weekly_off_check CHECK (weekly_off IS NULL OR (weekly_off BETWEEN 0 AND 6)),
  theme            TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('system', 'light', 'dark')),
  max_advance_percent INT NOT NULL DEFAULT 100 CHECK (max_advance_percent BETWEEN 1 AND 200)
);
INSERT INTO settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Migration: databases created before "No weekly off" existed have weekly_off NOT NULL with a
-- 0–6-only check. Relax both once; a no-op on databases that are already migrated.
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

-- Migration: add max_advance_percent column to settings if missing (existing databases).
ALTER TABLE settings ADD COLUMN IF NOT EXISTS max_advance_percent INT NOT NULL DEFAULT 100 CHECK (max_advance_percent BETWEEN 1 AND 200);

-- Migration: add over_cap column to advances if missing (existing databases).
ALTER TABLE advances ADD COLUMN IF NOT EXISTS over_cap BOOLEAN NOT NULL DEFAULT false;
