import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { formatAdIso, getNepalAdParts } from '@/lib/nepali-date';
import { listMenuItems, listPackagesWithVersions } from '@/modules/venue/menus-packages';
import { PackagesClient } from '@/components/venue/packages-client';

export default async function VenuePackagesPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!ctx.enabledModules.has('venue_banquet')) notFound();
  if (!hasPermission(ctx.role, 'venue:manage')) redirect('/venue/calendar');

  const [packages, menuItems] = await Promise.all([
    listPackagesWithVersions({ tenantId: ctx.tenantId, userId: ctx.userId }),
    listMenuItems({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }),
  ]);

  return (
    <PackagesClient
      initialPackages={packages}
      initialMenuItems={menuItems}
      todayAd={formatAdIso(getNepalAdParts(new Date()))}
      numberFormat={ctx.numberFormat}
    />
  );
}
