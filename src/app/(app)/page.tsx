import React from 'react';
import { redirect } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { loadDashboardData } from '@/modules/core/dashboard';
import { DashboardClient } from '@/components/dashboard/dashboard-client';

export default async function DashboardPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId || !ctx.tenantName) redirect('/login');

  const data = await loadDashboardData(ctx, 'fy');
  return (
    <DashboardClient
      initialData={data}
      numberFormat={ctx.numberFormat}
      tenantName={ctx.tenantName}
    />
  );
}
