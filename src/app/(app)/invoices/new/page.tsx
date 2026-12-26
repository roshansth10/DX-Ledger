import React from 'react';
import { redirect } from 'next/navigation';
import { asc, eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import { tenantBranches } from '@/db/schema';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { formatAdIso, getNepalAdParts } from '@/lib/nepali-date';
import { listCustomers } from '@/modules/billing/customers';
import { listCatalogItems } from '@/modules/billing/catalog';
import { InvoiceEditorClient } from '@/components/billing/invoice-editor-client';

export default async function NewInvoicePage({
  searchParams,
}: {
  searchParams: Promise<{ customerId?: string }>;
}) {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!hasPermission(ctx.role, 'invoices:create')) redirect('/invoices');

  const sp = await searchParams;
  const [custRows, catalogRows, branchRows] = await Promise.all([
    listCustomers({ tenantId: ctx.tenantId, userId: ctx.userId }),
    listCatalogItems({ tenantId: ctx.tenantId, userId: ctx.userId }),
    withTenantTx({ tenantId: ctx.tenantId, userId: ctx.userId }, async (tx) =>
      tx
        .select({
          id: tenantBranches.id,
          name: tenantBranches.name,
          isDefault: tenantBranches.isDefault,
        })
        .from(tenantBranches)
        .where(eq(tenantBranches.tenantId, ctx.tenantId!))
        .orderBy(asc(tenantBranches.name)),
    ),
  ]);

  const defaultBranch = branchRows.find((b) => b.isDefault) ?? branchRows[0];
  const todayAd = formatAdIso(getNepalAdParts(new Date()));
  const dueDateObj = new Date(`${todayAd}T00:00:00Z`);
  dueDateObj.setUTCDate(dueDateObj.getUTCDate() + 15);
  const dueAd = dueDateObj.toISOString().slice(0, 10);

  return (
    <InvoiceEditorClient
      mode="create"
      tenantId={ctx.tenantId}
      vatRegistered={ctx.vatRegistered}
      numberFormat={ctx.numberFormat}
      venueEnabled={ctx.enabledModules.has('venue_banquet')}
      canIssue={hasPermission(ctx.role, 'invoices:issue')}
      customers={custRows.map((c) => ({
        id: c.id,
        name: c.name,
        panVatNumber: c.panVatNumber,
        address: c.address,
        phone: c.phone,
      }))}
      catalog={catalogRows.map((c) => ({
        id: c.id,
        name: c.name,
        description: c.description,
        unit: c.unit,
        sellingPricePaisa: c.sellingPricePaisa,
        taxClass: c.taxClass,
      }))}
      branches={branchRows}
      initialData={{
        customerId: sp.customerId ?? '',
        branchId: defaultBranch?.id ?? '',
        invoiceType: ctx.vatRegistered ? 'TAX_INVOICE' : 'PAN_BILL',
        pricingMode: 'TAX_EXCLUSIVE',
        taxPointMode: ctx.vatRegistered ? 'FULL_AT_INVOICE' : 'PAN_NON_VAT',
        invoiceDateAd: todayAd,
        dueDateAd: dueAd,
        paymentTerms: 'Due within 15 days',
        referenceCode: '',
        notes: '',
        invoiceDiscountType: 'FIXED',
        invoiceDiscountValue: '0',
        lines: [
          {
            key: 'row-initial',
            catalogItemId: null,
            title: '',
            description: '',
            unit: 'Unit',
            quantity: '1',
            rate: '0',
            lineDiscountType: 'FIXED',
            lineDiscountValue: '0',
            taxClass: ctx.vatRegistered ? 'TAXABLE_13' : 'NON_VAT',
          },
        ],
      }}
    />
  );
}
