import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { asc, desc, eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import { tenantBranches } from '@/db/schema';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { formatAdIso, getNepalAdParts } from '@/lib/nepali-date';
import { canSeeVenueFinancials, listCalendarBookings } from '@/modules/venue/bookings';
import { listLaganDates } from '@/modules/venue/availability';
import { listHalls } from '@/modules/venue/halls';
import { CalendarClient } from '@/components/venue/calendar-client';

export default async function VenueCalendarPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!ctx.enabledModules.has('venue_banquet')) notFound();

  const todayAd = formatAdIso(getNepalAdParts(new Date()));
  const dFrom = new Date(`${todayAd}T00:00:00Z`);
  dFrom.setUTCDate(dFrom.getUTCDate() - 30);
  const dTo = new Date(`${todayAd}T00:00:00Z`);
  dTo.setUTCDate(dTo.getUTCDate() + 45);

  const [bookings, lagans, halls, branches] = await Promise.all([
    listCalendarBookings(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      { dateFrom: dFrom.toISOString().slice(0, 10), dateTo: dTo.toISOString().slice(0, 10) },
    ),
    listLaganDates({ tenantId: ctx.tenantId, userId: ctx.userId }),
    listHalls({ tenantId: ctx.tenantId, userId: ctx.userId }),
    withTenantTx({ tenantId: ctx.tenantId, userId: ctx.userId }, async (tx) =>
      tx.select({ id: tenantBranches.id, name: tenantBranches.name }).from(tenantBranches).where(eq(tenantBranches.tenantId, ctx.tenantId!)).orderBy(desc(tenantBranches.isDefault), asc(tenantBranches.name)),
    ),
  ]);

  return (
    <CalendarClient
      initialBookings={bookings}
      initialLagans={lagans.map((l) => ({ id: l.id, dateAd: l.dateAd, dateBs: l.dateBs, label: l.label }))}
      halls={halls.map((h) => ({ id: h.id, name: h.name, branchId: h.branchId }))}
      branches={branches}
      todayAd={todayAd}
      numberFormat={ctx.numberFormat}
      canViewFinancials={canSeeVenueFinancials(ctx.role)}
      canManage={hasPermission(ctx.role, 'venue:manage')}
    />
  );
}
