import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { asc, desc, eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import { tenantBranches } from '@/db/schema';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { listHalls, listShifts } from '@/modules/venue/halls';
import { HallsClient } from '@/components/venue/halls-client';

export default async function VenueHallsPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!ctx.enabledModules.has('venue_banquet')) notFound();
  if (!hasPermission(ctx.role, 'venue:manage')) redirect('/venue/calendar');

  const [halls, shifts, branches] = await Promise.all([
    listHalls({ tenantId: ctx.tenantId, userId: ctx.userId }),
    listShifts({ tenantId: ctx.tenantId, userId: ctx.userId }),
    withTenantTx({ tenantId: ctx.tenantId, userId: ctx.userId }, async (tx) =>
      tx.select({ id: tenantBranches.id, name: tenantBranches.name }).from(tenantBranches).where(eq(tenantBranches.tenantId, ctx.tenantId!)).orderBy(desc(tenantBranches.isDefault), asc(tenantBranches.name)),
    ),
  ]);

  return <HallsClient initialHalls={halls} initialShifts={shifts} branches={branches} numberFormat={ctx.numberFormat} />;
}
