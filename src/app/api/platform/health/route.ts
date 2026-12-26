import { NextResponse } from 'next/server';
import { desc } from 'drizzle-orm';
import { getDb, pingDatabase } from '@/db';
import { scheduledJobRuns } from '@/db/schema';
import { requireApiPlatformAdmin } from '@/lib/auth/guards';

export async function GET() {
  const auth = await requireApiPlatformAdmin();
  if (auth.error) return auth.error;

  const dbOk = await pingDatabase().catch(() => false);
  const db = getDb();
  const recentJobs = dbOk
    ? await db
        .select({
          jobName: scheduledJobRuns.jobName,
          status: scheduledJobRuns.status,
          startedAt: scheduledJobRuns.startedAt,
          finishedAt: scheduledJobRuns.finishedAt,
          summary: scheduledJobRuns.summary,
        })
        .from(scheduledJobRuns)
        .orderBy(desc(scheduledJobRuns.startedAt))
        .limit(10)
    : [];

  return NextResponse.json({
    database: dbOk ? 'connected' : 'unreachable',
    irdListingApproved: process.env.COMPLIANCE_IRD_LISTING_APPROVED === 'true',
    blobStorageConfigured: Boolean(process.env.BLOB_READ_WRITE_TOKEN),
    cronSecretConfigured: Boolean(process.env.CRON_SECRET),
    recentJobs: recentJobs.map((j) => ({
      ...j,
      startedAt: j.startedAt.toISOString(),
      finishedAt: j.finishedAt?.toISOString() ?? null,
    })),
    timestamp: new Date().toISOString(),
  });
}
