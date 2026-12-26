import React from 'react';
import { redirect } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { generateReport } from '@/modules/billing/reports';
import { ReportsClient } from '@/components/billing/reports-client';

export default async function ReportsPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!hasPermission(ctx.role, 'reports:view')) redirect('/');

  const initialReport = await generateReport(
    { tenantId: ctx.tenantId, userId: ctx.userId },
    'sales-summary',
    { numberFormat: ctx.numberFormat },
  );

  return <ReportsClient initialReport={initialReport} />;
}
