import React from 'react';
import { redirect } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { listVendors } from '@/modules/billing/vendors';
import { VendorsClient } from '@/components/billing/vendors-client';

export default async function VendorsPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!hasPermission(ctx.role, 'purchases:manage')) redirect('/');

  const vendors = await listVendors({ tenantId: ctx.tenantId, userId: ctx.userId });
  return <VendorsClient initialVendors={vendors} numberFormat={ctx.numberFormat} />;
}
