import React from 'react';
import { redirect } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { listCatalogItems } from '@/modules/billing/catalog';
import { CatalogClient } from '@/components/billing/catalog-client';

export default async function CatalogPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!hasPermission(ctx.role, 'invoices:read')) redirect('/');

  const items = await listCatalogItems({ tenantId: ctx.tenantId, userId: ctx.userId });
  return (
    <CatalogClient
      initialItems={items}
      numberFormat={ctx.numberFormat}
      canManage={hasPermission(ctx.role, 'catalog:manage')}
    />
  );
}
