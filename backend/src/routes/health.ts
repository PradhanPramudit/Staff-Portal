import type { Request, Response } from 'express';
import { pool } from '../db.js';

export async function getHealth(_req: Request, res: Response): Promise<void> {
  const uptime = process.uptime();
  let dbStatus = 'unknown';
  try {
    await pool.query('SELECT 1');
    dbStatus = 'connected';
  } catch {
    dbStatus = 'disconnected';
  }
  res.json({ status: 'healthy', uptime, db: dbStatus });
}
