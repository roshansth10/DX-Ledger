import crypto from 'node:crypto';
import { getDb } from '@/db';
import { sql } from 'drizzle-orm';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: Date;
}

function hashIdentifier(scope: string, identifier: string): string {
  return crypto.createHash('sha256').update(`${scope}:${identifier}`).digest('hex');
}

/**
 * Persistent PostgreSQL windowed rate limiter for public API routes.
 * Safe across restarts and multiple Next.js server instances.
 */
export async function checkPublicRateLimit(params: {
  scope: string;
  identifier: string;
  maxHits: number;
  windowSeconds: number;
}): Promise<RateLimitResult> {
  const nowMs = Date.now();
  const windowMs = params.windowSeconds * 1000;
  const bucketStartMs = Math.floor(nowMs / windowMs) * windowMs;
  const windowStart = new Date(bucketStartMs);
  const resetAt = new Date(bucketStartMs + windowMs);
  const keyHash = hashIdentifier(params.scope, params.identifier);

  const db = getDb();
  const res = await db.execute<{ hit_count: number }>(sql`
    INSERT INTO public_rate_limits (scope, key_hash, window_start, hit_count)
    VALUES (${params.scope}, ${keyHash}, ${windowStart.toISOString()}::timestamptz, 1)
    ON CONFLICT (scope, key_hash, window_start)
    DO UPDATE SET hit_count = public_rate_limits.hit_count + 1
    RETURNING hit_count
  `);

  const count = Number(res.rows[0]?.hit_count ?? 1);
  return {
    allowed: count <= params.maxHits,
    remaining: Math.max(0, params.maxHits - count),
    resetAt,
  };
}
