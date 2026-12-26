import React from 'react';
import { redirect } from 'next/navigation';
import { asc, desc, eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import { tenantBranches } from '@/db/schema';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { formatAdIso, getNepalAdParts } from '@/lib/nepali-date';
import { getDaybookForDate, listDaybookSessions } from '@/modules/billing/daybook';
import { DaybookClient } from '@/components/billing/daybook-client';

export default async function DaybookPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!hasPermission(ctx.role, 'daybook:manage')) redirect('/');

  const branches = await withTenantTx({ tenantId: ctx.tenantId, userId: ctx.userId }, async (tx) =>
    tx
      .select({ id: tenantBranches.id, name: tenantBranches.name })
      .from(tenantBranches)
      .where(eq(tenantBranches.tenantId, ctx.tenantId!))
      .orderBy(desc(tenantBranches.isDefault), asc(tenantBranches.name)),
  );
  const todayAd = formatAdIso(getNepalAdParts(new Date()));
  const [summary, history] = await Promise.all([
    branches[0]
      ? getDaybookForDate(
          { tenantId: ctx.tenantId, userId: ctx.userId },
          { branchId: branches[0].id, businessDateAd: todayAd },
        )
      : Promise.resolve(null),
    listDaybookSessions({ tenantId: ctx.tenantId, userId: ctx.userId }),
  ]);

  return (
    <DaybookClient
      initialSummary={summary}
      initialHistory={history}
      branches={branches}
      numberFormat={ctx.numberFormat}
      canApprove={hasPermission(ctx.role, 'daybook:approve')}
    />
  );
}
