import React from 'react';
import { redirect } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { listInvoices } from '@/modules/billing/invoices';
import { InvoicesListClient } from '@/components/billing/invoices-list-client';

export default async function InvoicesPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!hasPermission(ctx.role, 'invoices:read')) redirect('/');

  const { rows, total } = await listInvoices({ tenantId: ctx.tenantId, userId: ctx.userId });
  return (
    <InvoicesListClient
      initialRows={rows}
      initialTotal={total}
      numberFormat={ctx.numberFormat}
      canCreate={hasPermission(ctx.role, 'invoices:create')}
    />
  );
}
