import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { listBeos } from '@/modules/venue/beos';
import { BeosClient } from '@/components/venue/beos-client';

export default async function VenueBeosPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!ctx.enabledModules.has('venue_banquet')) notFound();

  const beos = await listBeos({ tenantId: ctx.tenantId, userId: ctx.userId });
  return <BeosClient initialBeos={beos} canManage={hasPermission(ctx.role, 'venue:manage')} />;
}
