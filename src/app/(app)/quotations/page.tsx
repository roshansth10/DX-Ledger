import React from 'react';
import { redirect } from 'next/navigation';
import { asc, eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import { tenantBranches } from '@/db/schema';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { formatAdIso, getNepalAdParts } from '@/lib/nepali-date';
import { listQuotations } from '@/modules/billing/quotations';
import { listCustomers } from '@/modules/billing/customers';
import { listCatalogItems } from '@/modules/billing/catalog';
import { QuotationsClient } from '@/components/billing/quotations-client';

export default async function QuotationsPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!hasPermission(ctx.role, 'quotations:manage')) redirect('/');

  const [quotes, custs, catalog, branches] = await Promise.all([
    listQuotations({ tenantId: ctx.tenantId, userId: ctx.userId }),
    listCustomers({ tenantId: ctx.tenantId, userId: ctx.userId }),
    listCatalogItems({ tenantId: ctx.tenantId, userId: ctx.userId }),
    withTenantTx({ tenantId: ctx.tenantId, userId: ctx.userId }, async (tx) =>
      tx
        .select({ id: tenantBranches.id, name: tenantBranches.name, isDefault: tenantBranches.isDefault })
        .from(tenantBranches)
        .where(eq(tenantBranches.tenantId, ctx.tenantId!))
        .orderBy(asc(tenantBranches.name)),
    ),
  ]);

  return (
    <QuotationsClient
      initialQuotes={quotes}
      customers={custs.map((c) => ({ id: c.id, name: c.name }))}
      catalog={catalog.map((c) => ({
        id: c.id,
        name: c.name,
        unit: c.unit,
        sellingPricePaisa: c.sellingPricePaisa,
        taxClass: c.taxClass,
      }))}
      branches={branches}
      todayAd={formatAdIso(getNepalAdParts(new Date()))}
      numberFormat={ctx.numberFormat}
    />
  );
}
