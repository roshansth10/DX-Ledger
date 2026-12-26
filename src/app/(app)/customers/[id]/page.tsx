import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { getCustomerDetail } from '@/modules/billing/customers';
import { CustomerDetailClient } from '@/components/billing/customer-detail-client';

export default async function CustomerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!hasPermission(ctx.role, 'invoices:read')) redirect('/');

  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const detail = await getCustomerDetail({ tenantId: ctx.tenantId, userId: ctx.userId }, id);
  if (!detail) notFound();

  return (
    <CustomerDetailClient
      initialDetail={detail}
      numberFormat={ctx.numberFormat}
      canManage={hasPermission(ctx.role, 'customers:manage')}
    />
  );
}
