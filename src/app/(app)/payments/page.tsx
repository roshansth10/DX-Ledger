import React from 'react';
import { redirect } from 'next/navigation';
import { asc, eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import { tenantBranches } from '@/db/schema';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { formatAdIso, getNepalAdParts } from '@/lib/nepali-date';
import { listPayments } from '@/modules/billing/payments';
import { listCustomers } from '@/modules/billing/customers';
import { listInvoices } from '@/modules/billing/invoices';
import { PaymentsClient } from '@/components/billing/payments-client';

export default async function PaymentsPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!hasPermission(ctx.role, 'invoices:read')) redirect('/');

  const [payData, custs, invs, branches] = await Promise.all([
    listPayments({ tenantId: ctx.tenantId, userId: ctx.userId }),
    listCustomers({ tenantId: ctx.tenantId, userId: ctx.userId }),
    listInvoices({ tenantId: ctx.tenantId, userId: ctx.userId }, { status: 'ISSUED', pageSize: 100 }),
    withTenantTx({ tenantId: ctx.tenantId, userId: ctx.userId }, async (tx) =>
      tx
        .select({ id: tenantBranches.id, name: tenantBranches.name, isDefault: tenantBranches.isDefault })
        .from(tenantBranches)
        .where(eq(tenantBranches.tenantId, ctx.tenantId!))
        .orderBy(asc(tenantBranches.name)),
    ),
  ]);

  return (
    <PaymentsClient
      initialData={payData}
      customers={custs.map((c) => ({ id: c.id, name: c.name }))}
      branches={branches}
      openInvoices={invs.rows
        .filter((i) => BigInt(i.balanceDuePaisa) > 0n)
        .map((i) => ({
          id: i.id,
          invoiceNumber: i.invoiceNumber,
          customerId: i.customerId,
          balanceDuePaisa: i.balanceDuePaisa,
        }))}
      todayAd={formatAdIso(getNepalAdParts(new Date()))}
      numberFormat={ctx.numberFormat}
      canRecord={hasPermission(ctx.role, 'payments:record')}
      canReverse={hasPermission(ctx.role, 'payments:reverse')}
    />
  );
}
