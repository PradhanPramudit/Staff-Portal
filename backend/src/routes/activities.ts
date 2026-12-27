import type { Request, Response } from 'express';
import { pool } from '../db.js';
import { queryString, requireRecord } from '../validate.js';
import { getOrgId } from '../middleware/auth.js';
import type { ActivityEntry } from '../types.js';

export async function listActivities(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const limit = queryString(req.query['limit'], 'limit');
  const limitNum = limit ? parseInt(limit, 10) : 10;

  if (isNaN(limitNum) || limitNum < 1 || limitNum > 100) {
    res.status(400).json({ error: 'Limit must be between 1 and 100' });
    return;
  }

  const { rows } = await pool.query<ActivityEntry>(
    `SELECT id, at::text, type, message, meta
       FROM activities
      WHERE organization_id = $1
      ORDER BY at DESC
      LIMIT $2`,
    [orgId, limitNum],
  );

  res.json(rows);
}

export async function createActivity(req: Request, res: Response): Promise<void> {
  const orgId = getOrgId(req);
  const body = requireRecord(req.body);
  const id = body['id'] as string | undefined;
  const type = body['type'] as string;
  const message = body['message'] as string;
  const meta = body['meta'] as Record<string, unknown> | undefined;

  if (!type || !message) {
    res.status(400).json({ error: 'Missing type or message' });
    return;
  }

  const { rows } = await pool.query<ActivityEntry>(
    `INSERT INTO activities (id, organization_id, type, message, meta)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, at::text, type, message, meta`,
    [id || `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, orgId, type, message, meta || null],
  );

  res.status(201).json(rows[0]);
}
