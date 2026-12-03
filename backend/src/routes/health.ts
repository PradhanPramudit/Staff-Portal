import type { Request, Response } from 'express';
import { pool } from '../db.js';

export async function getHealth(_req: Request, res: Response): Promise<void> {
  const uptime = process.uptime();
  try {
    await pool.query('SELECT 1');
    res.status(200).json({ status: 'healthy', uptime, db: 'connected' });
  } catch {
    res.status(503).json({ status: 'unhealthy', uptime, db: 'disconnected' });
  }
}
