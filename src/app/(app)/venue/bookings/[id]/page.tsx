import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { formatAdIso, getNepalAdParts } from '@/lib/nepali-date';
import { getBookingDetail } from '@/modules/venue/bookings';
import { EventWorkspaceClient } from '@/components/venue/event-workspace-client';

export default async function VenueBookingDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!ctx.enabledModules.has('venue_banquet')) notFound();

  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const detail = await getBookingDetail(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    id,
  );
  if (!detail) notFound();

  return (
    <EventWorkspaceClient
      detail={detail as never}
      numberFormat={ctx.numberFormat}
      canManage={hasPermission(ctx.role, 'venue:manage')}
      todayAd={formatAdIso(getNepalAdParts(new Date()))}
    />
  );
}
