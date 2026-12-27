import type { Request, Response } from 'express';
import { pool, withTransaction } from '../db.js';
import { requireRecord, readString, readEnum, readInt, readNullableInt, requireRow } from '../validate.js';
import { getOrgId } from '../middleware/auth.js';
import type { Settings, NumberFormat, DivisorMode, Theme } from '../types.js';

const SETTINGS_SELECT = `business_name AS "businessName", currency_symbol AS "currencySymbol",
            number_format AS "numberFormat",
            jsonb_build_object('mode', divisor_mode, 'custom', divisor_custom) AS divisor,
            weekly_off AS "weeklyOff", theme,
            max_advance_percent AS "maxAdvancePercent"`;

export async function getSettings(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const { rows } = await pool.query<Settings>(
    `SELECT ${SETTINGS_SELECT}
       FROM settings
      WHERE organization_id = $1`,
    [orgId],
  );
  res.json(requireRow(rows, 'Settings'));
}

export async function updateSettings(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const existing = requireRow(
    (
      await pool.query<Settings>(
        `SELECT ${SETTINGS_SELECT}
           FROM settings
          WHERE organization_id = $1`,
        [orgId],
      )
    ).rows,
    'Settings',
  );

  const body = requireRecord(req.body);
  const businessName = readString(body, 'businessName', existing.businessName);
  const currencySymbol = readString(body, 'currencySymbol', existing.currencySymbol);
  const numberFormat = readEnum<NumberFormat>(body, 'numberFormat', ['indian', 'international'], existing.numberFormat);
  const divisor = body['divisor'];
  const divisorObj = typeof divisor === 'object' && divisor !== null ? (divisor as Record<string, unknown>) : existing.divisor;
  const divisorMode = readEnum<DivisorMode>(divisorObj, 'mode', ['30', 'month_days', 'custom'], existing.divisor.mode);
  const divisorCustom = readInt(divisorObj, 'custom', existing.divisor.custom, { min: 1 });
  const weeklyOff = readNullableInt(body, 'weeklyOff', existing.weeklyOff, { min: 0, max: 6 });
  const theme = readEnum<Theme>(body, 'theme', ['system', 'light', 'dark'], existing.theme);
  const maxAdvancePercent = readInt(body, 'maxAdvancePercent', existing.maxAdvancePercent, { min: 1, max: 200 });

  const updated = await withTransaction(async (client) => {
    const { rows } = await client.query<Settings>(
      `UPDATE settings
          SET business_name = $2, currency_symbol = $3, number_format = $4,
              divisor_mode = $5, divisor_custom = $6, weekly_off = $7, theme = $8,
              max_advance_percent = $9
        WHERE organization_id = $1
        RETURNING ${SETTINGS_SELECT}`,
      [orgId, businessName, currencySymbol, numberFormat, divisorMode, divisorCustom, weeklyOff, theme, maxAdvancePercent],
    );

    if (businessName !== existing.businessName) {
      await client.query(
        `UPDATE organizations SET name = $2, updated_at = now() WHERE id = $1`,
        [orgId, businessName],
      );
    }

    return requireRow(rows, 'Settings');
  });

  res.json(updated);
}
