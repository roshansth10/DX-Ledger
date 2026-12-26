import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { lt, and, eq, isNotNull } from 'drizzle-orm';
import { getDb, withPublicTenantTx } from '@/db';
import {
  authTokens,
  publicRateLimits,
  scheduledJobRuns,
  tenants,
  userSessions,
} from '@/db/schema';
import { expireStaleHoldsTx } from '@/modules/venue/availability';

function verifyBearerSecret(headerVal: string | null, expected: string | undefined): boolean {
  if (!expected || !headerVal) return false;
  const match = /^Bearer\s+(.+)$/i.exec(headerVal.trim());
  if (!match) return false;
  const provided = Buffer.from(match[1]!.trim(), 'utf8');
  const secret = Buffer.from(expected, 'utf8');
  if (provided.length !== secret.length) return false;
  return crypto.timingSafeEqual(provided, secret);
}

/**
 * Authenticated, idempotent scheduled maintenance endpoint (Vercel Schedules / Cron).
 * Expires stale tentative venue holds, prunes expired sessions, used/expired auth tokens,
 * and stale public rate-limit buckets.
 */
export async function GET(req: Request) {
  if (!verifyBearerSecret(req.headers.get('authorization'), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const executionId =
    req.headers.get('x-vercel-execution-id') ||
    req.headers.get('x-idempotency-key') ||
    `maint-${new Date().toISOString().slice(0, 13)}`; // hourly idempotency bucket fallback

  const db = getDb();
  const inserted = await db
    .insert(scheduledJobRuns)
    .values({
      jobName: 'daily_maintenance',
      executionId,
      status: 'RUNNING',
    })
    .onConflictDoNothing()
    .returning({ id: scheduledJobRuns.id });

  if (inserted.length === 0) {
    return NextResponse.json({ ok: true, deduplicated: true, executionId });
  }

  try {
    const now = new Date();
    const rateCutoff = new Date(Date.now() - 48 * 3600000);

    await db.delete(userSessions).where(lt(userSessions.expiresAt, now));
    await db.delete(authTokens).where(lt(authTokens.expiresAt, now));
    await db.delete(authTokens).where(isNotNull(authTokens.usedAt));
    await db.delete(publicRateLimits).where(lt(publicRateLimits.windowStart, rateCutoff));

    const activeTenants = await db
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.status, 'ACTIVE'));

    let expiredHolds = 0;
    for (const t of activeTenants) {
      expiredHolds += await withPublicTenantTx(t.id, async (_tx, client) => {
        return expireStaleHoldsTx(client, t.id);
      });
    }

    const summary = {
      activeTenantsChecked: activeTenants.length,
      expiredHoldsReleased: expiredHolds,
    };

    await db
      .update(scheduledJobRuns)
      .set({ status: 'COMPLETED', finishedAt: new Date(), summary })
      .where(and(eq(scheduledJobRuns.executionId, executionId)));

    return NextResponse.json({ ok: true, executionId, summary });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Maintenance job error';
    await db
      .update(scheduledJobRuns)
      .set({ status: 'FAILED', finishedAt: new Date(), errorMessage: message.slice(0, 500) })
      .where(eq(scheduledJobRuns.executionId, executionId));
    return NextResponse.json({ ok: false, error: 'Maintenance run failed' }, { status: 500 });
  }
}
