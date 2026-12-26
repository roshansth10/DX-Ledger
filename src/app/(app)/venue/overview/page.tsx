import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { canSeeVenueFinancials } from '@/modules/venue/bookings';
import { getVenueOverview } from '@/modules/venue/overview';
import { VenueOverviewClient } from '@/components/venue/overview-client';

export default async function VenueOverviewPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!ctx.enabledModules.has('venue_banquet')) notFound();
  if (!canSeeVenueFinancials(ctx.role)) redirect('/venue/calendar');

  const data = await getVenueOverview({ tenantId: ctx.tenantId, userId: ctx.userId });
  return <VenueOverviewClient data={data} numberFormat={ctx.numberFormat} />;
}
