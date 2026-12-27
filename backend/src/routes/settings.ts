import type { Request, Response } from 'express';
import { pool } from '../db.js';
import { requireRecord, readString, readEnum, readInt, readNullableInt, requireRow } from '../validate.js';
import type { Settings, NumberFormat, DivisorMode, Theme } from '../types.js';

export async function getSettings(_req: Request, res: Response): Promise<void> {
  const { rows } = await pool.query<Settings>(
    `SELECT business_name AS "businessName", currency_symbol AS "currencySymbol",
            number_format AS "numberFormat",
            jsonb_build_object('mode', divisor_mode, 'custom', divisor_custom) AS divisor,
            weekly_off AS "weeklyOff", theme,
            max_advance_percent AS "maxAdvancePercent"
       FROM settings
      WHERE id = 1`,
  );
  res.json(requireRow(rows, 'Settings'));
}

export async function updateSettings(req: Request, res: Response): Promise<void> {
  const existing = requireRow(
    (
      await pool.query<Settings>(
        `SELECT business_name AS "businessName", currency_symbol AS "currencySymbol",
                number_format AS "numberFormat",
                jsonb_build_object('mode', divisor_mode, 'custom', divisor_custom) AS divisor,
                weekly_off AS "weeklyOff", theme
           FROM settings WHERE id = 1`,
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

  const { rows } = await pool.query<Settings>(
    `UPDATE settings
        SET business_name = $1, currency_symbol = $2, number_format = $3,
            divisor_mode = $4, divisor_custom = $5, weekly_off = $6, theme = $7,
            max_advance_percent = $8
      WHERE id = 1
      RETURNING business_name AS "businessName", currency_symbol AS "currencySymbol",
                number_format AS "numberFormat",
                jsonb_build_object('mode', divisor_mode, 'custom', divisor_custom) AS divisor,
                weekly_off AS "weeklyOff", theme,
                max_advance_percent AS "maxAdvancePercent"`,
    [businessName, currencySymbol, numberFormat, divisorMode, divisorCustom, weeklyOff, theme, maxAdvancePercent],
  );
  res.json(requireRow(rows, 'Settings'));
}
