import React from 'react';
import { redirect } from 'next/navigation';
import { asc, desc, eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import { tenantBranches } from '@/db/schema';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { formatAdIso, getNepalAdParts } from '@/lib/nepali-date';
import { listExpenseCategories, listExpenses } from '@/modules/billing/expenses';
import { listVendors } from '@/modules/billing/vendors';
import { ExpensesClient } from '@/components/billing/expenses-client';

export default async function ExpensesPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!hasPermission(ctx.role, 'expenses:manage')) redirect('/');

  const [data, categories, vendors, branches] = await Promise.all([
    listExpenses({ tenantId: ctx.tenantId, userId: ctx.userId }),
    listExpenseCategories({ tenantId: ctx.tenantId, userId: ctx.userId }),
    listVendors({ tenantId: ctx.tenantId, userId: ctx.userId }),
    withTenantTx({ tenantId: ctx.tenantId, userId: ctx.userId }, async (tx) =>
      tx
        .select({ id: tenantBranches.id, name: tenantBranches.name })
        .from(tenantBranches)
        .where(eq(tenantBranches.tenantId, ctx.tenantId!))
        .orderBy(desc(tenantBranches.isDefault), asc(tenantBranches.name)),
    ),
  ]);

  return (
    <ExpensesClient
      initialRows={data.rows}
      initialSummary={data.summary}
      categories={categories}
      vendors={vendors.map((v) => ({ id: v.id, name: v.name }))}
      branches={branches}
      numberFormat={ctx.numberFormat}
      todayAd={formatAdIso(getNepalAdParts(new Date()))}
    />
  );
}
