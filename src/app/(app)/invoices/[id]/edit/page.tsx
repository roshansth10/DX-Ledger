import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { asc, eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import { tenantBranches } from '@/db/schema';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { milliToQtyString, paisaToPlainString } from '@/lib/money';
import { getInvoiceDetail } from '@/modules/billing/invoices';
import { listCustomers } from '@/modules/billing/customers';
import { listCatalogItems } from '@/modules/billing/catalog';
import { InvoiceEditorClient } from '@/components/billing/invoice-editor-client';

export default async function EditInvoicePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!hasPermission(ctx.role, 'invoices:create')) redirect('/invoices');

  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const detail = await getInvoiceDetail({ tenantId: ctx.tenantId, userId: ctx.userId }, id);
  if (!detail) notFound();
  // Never allow editing finalized invoices — redirect to immutable view
  if (detail.invoice.status === 'ISSUED') redirect(`/invoices/${id}`);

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

  const inv = detail.invoice;
  return (
    <InvoiceEditorClient
      mode="edit"
      invoiceId={id}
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
        customerId: inv.customerId,
        branchId: inv.branchId,
        invoiceType: inv.invoiceType,
        pricingMode: inv.pricingMode,
        taxPointMode: inv.taxPointMode,
        invoiceDateAd: inv.invoiceDateAd,
        dueDateAd: inv.dueDateAd ?? '',
        paymentTerms: inv.paymentTerms ?? 'Due within 15 days',
        referenceCode: inv.referenceCode ?? '',
        notes: inv.notes ?? '',
        invoiceDiscountType: inv.invoiceDiscountType,
        invoiceDiscountValue:
          inv.invoiceDiscountType === 'PERCENT'
            ? (Number(inv.invoiceDiscountValue) / 100).toString()
            : paisaToPlainString(BigInt(inv.invoiceDiscountValue)),
        lines: detail.items.map((it) => ({
          key: it.id,
          catalogItemId: it.catalogItemId,
          title: it.title,
          description: it.description ?? '',
          unit: it.unit,
          quantity: milliToQtyString(BigInt(it.quantityMilli)),
          rate: paisaToPlainString(BigInt(it.ratePaisa)),
          lineDiscountType: it.lineDiscountType,
          lineDiscountValue:
            it.lineDiscountType === 'PERCENT'
              ? (Number(it.lineDiscountValue) / 100).toString()
              : paisaToPlainString(BigInt(it.lineDiscountValue)),
          taxClass: it.taxClass,
        })),
      }}
    />
  );
}
