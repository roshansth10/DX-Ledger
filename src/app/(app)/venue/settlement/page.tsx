import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { listCalendarBookings } from '@/modules/venue/bookings';
import { SettlementClient } from '@/components/venue/settlement-client';

export default async function VenueSettlementPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!ctx.enabledModules.has('venue_banquet')) notFound();
  if (!hasPermission(ctx.role, 'venue:manage')) redirect('/venue/calendar');

  const bookings = await listCalendarBookings({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });
  return (
    <SettlementClient
      bookings={bookings.filter((b) => b.status !== 'MAINTENANCE_BLOCK' && b.status !== 'CANCELLED')}
      numberFormat={ctx.numberFormat}
    />
  );
}
