import React from 'react';
import { redirect } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { listCustomers } from '@/modules/billing/customers';
import { CustomersClient } from '@/components/billing/customers-client';

export default async function CustomersPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!hasPermission(ctx.role, 'invoices:read')) redirect('/');

  const rows = await listCustomers({ tenantId: ctx.tenantId, userId: ctx.userId });
  return (
    <CustomersClient
      initialCustomers={rows}
      numberFormat={ctx.numberFormat}
      canManage={hasPermission(ctx.role, 'customers:manage')}
    />
  );
}
