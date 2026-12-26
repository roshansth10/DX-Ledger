import React from 'react';
import { redirect } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { formatAdIso, getNepalAdParts } from '@/lib/nepali-date';
import { listAdjustments } from '@/modules/billing/adjustments';
import { listInvoices } from '@/modules/billing/invoices';
import { AdjustmentsClient } from '@/components/billing/adjustments-client';

export default async function CreditNotesPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!hasPermission(ctx.role, 'reports:view')) redirect('/');

  const [notes, invs] = await Promise.all([
    listAdjustments({ tenantId: ctx.tenantId, userId: ctx.userId }, 'CREDIT'),
    listInvoices({ tenantId: ctx.tenantId, userId: ctx.userId }, { status: 'ISSUED', pageSize: 100 }),
  ]);

  return (
    <AdjustmentsClient
      type="CREDIT"
      initialNotes={notes}
      issuedInvoices={invs.rows.map((i) => ({
        id: i.id,
        invoiceNumber: i.invoiceNumber,
        customerName: i.customerName,
        grandTotalPaisa: i.grandTotalPaisa,
      }))}
      todayAd={formatAdIso(getNepalAdParts(new Date()))}
      numberFormat={ctx.numberFormat}
      canApprove={hasPermission(ctx.role, 'adjustments:approve')}
    />
  );
}
