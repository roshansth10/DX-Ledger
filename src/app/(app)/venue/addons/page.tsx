import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { listVenueAddons } from '@/modules/venue/menus-packages';
import { AddonsClient } from '@/components/venue/addons-client';

export default async function VenueAddonsPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!ctx.enabledModules.has('venue_banquet')) notFound();
  if (!hasPermission(ctx.role, 'venue:manage')) redirect('/venue/calendar');

  const addons = await listVenueAddons({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });
  return <AddonsClient initialAddons={addons} numberFormat={ctx.numberFormat} />;
}
