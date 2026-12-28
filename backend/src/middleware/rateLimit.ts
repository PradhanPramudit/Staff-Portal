import type { NextFunction, Request, Response } from 'express';
import { HttpError } from '../validate.js';

interface RateLimitOptions {
  keyPrefix: string;
  windowMs: number;
  max: number;
  message?: string;
}

interface Bucket {
  timestamps: number[];
}

const buckets = new Map<string, Bucket>();

// Prune stale buckets every 5 minutes so memory stays bounded.
setInterval(() => {
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const [key, bucket] of buckets.entries()) {
    const recent = bucket.timestamps.filter((t) => t > cutoff);
    if (recent.length === 0) {
      buckets.delete(key);
    } else {
      bucket.timestamps = recent;
    }
  }
}, 5 * 60 * 1000).unref();

export function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function createRateLimiter(opts: RateLimitOptions) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const windowStart = now - opts.windowMs;
    const ip = getClientIp(req);
    const key = `${opts.keyPrefix}:${ip}`;

    const existing = buckets.get(key);
    const recent = existing ? existing.timestamps.filter((t) => t > windowStart) : [];

    if (recent.length >= opts.max) {
      const oldest = recent[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + opts.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      next(
        new HttpError(
          429,
          opts.message ?? `Too many attempts. Please wait ${retryAfterSec} seconds and try again.`,
        ),
      );
      return;
    }

    recent.push(now);
    buckets.set(key, { timestamps: recent });
    next();
  };
}
