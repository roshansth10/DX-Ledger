import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { asc, desc, eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import { tenantBranches } from '@/db/schema';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { formatAdIso, getNepalAdParts } from '@/lib/nepali-date';
import { canSeeVenueFinancials, listCalendarBookings } from '@/modules/venue/bookings';
import { listHalls } from '@/modules/venue/halls';
import { listCustomers } from '@/modules/billing/customers';
import { listPackagesWithVersions } from '@/modules/venue/menus-packages';
import { BookingsClient } from '@/components/venue/bookings-client';

export default async function VenueBookingsPage({
  searchParams,
}: {
  searchParams: Promise<{ new?: string }>;
}) {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!ctx.enabledModules.has('venue_banquet')) notFound();

  const sp = await searchParams;
  const showFin = canSeeVenueFinancials(ctx.role);
  const [bookings, halls, branches, custs, pkgs] = await Promise.all([
    listCalendarBookings({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }),
    listHalls({ tenantId: ctx.tenantId, userId: ctx.userId }),
    withTenantTx({ tenantId: ctx.tenantId, userId: ctx.userId }, async (tx) =>
      tx.select({ id: tenantBranches.id, name: tenantBranches.name }).from(tenantBranches).where(eq(tenantBranches.tenantId, ctx.tenantId!)).orderBy(desc(tenantBranches.isDefault), asc(tenantBranches.name)),
    ),
    showFin ? listCustomers({ tenantId: ctx.tenantId, userId: ctx.userId }) : Promise.resolve([]),
    showFin ? listPackagesWithVersions({ tenantId: ctx.tenantId, userId: ctx.userId }) : Promise.resolve([]),
  ]);

  return (
    <BookingsClient
      initialBookings={bookings}
      halls={halls.map((h) => ({ id: h.id, name: h.name, branchId: h.branchId, maxCapacity: h.maxCapacity }))}
      branches={branches}
      customers={custs.map((c) => ({ id: c.id, name: c.name }))}
      packages={pkgs
        .filter((p) => p.currentVersion)
        .map((p) => ({
          id: p.id,
          name: p.name,
          perPlatePricePaisa: p.currentVersion!.perPlatePricePaisa,
          minGuests: p.currentVersion!.minGuests,
        }))}
      todayAd={formatAdIso(getNepalAdParts(new Date()))}
      numberFormat={ctx.numberFormat}
      canViewFinancials={showFin}
      canManage={hasPermission(ctx.role, 'venue:manage')}
      openWizardInitially={sp.new === '1'}
    />
  );
}
