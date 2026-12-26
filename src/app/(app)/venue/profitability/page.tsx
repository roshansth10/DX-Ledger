import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { getEventProfitabilityReport } from '@/modules/venue/profitability';
import { ProfitabilityClient } from '@/components/venue/profitability-client';

export default async function VenueProfitabilityPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!ctx.enabledModules.has('venue_banquet')) notFound();
  if (!hasPermission(ctx.role, 'venue:view_profitability')) redirect('/venue/calendar');

  const report = await getEventProfitabilityReport({ tenantId: ctx.tenantId, userId: ctx.userId });
  return (
    <ProfitabilityClient
      rows={report.rows}
      summary={report.summary}
      labelNote={report.labelNote}
      numberFormat={ctx.numberFormat}
    />
  );
}
