import { and, desc, eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import {
  customers,
  fiscalYears,
  invoiceItems,
  invoices,
  quotationItems,
  quotations,
  tenants,
} from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';
import { paisaToNepaliWords } from '@/lib/amount-in-words';
import {
  calculateInvoiceTotals,
  type DiscountType,
  type PricingMode,
  type TaxClass,
} from '@/lib/money';
import { adToBs, formatAdIso, formatBsIso, getFiscalYearForInstant, getNepalAdParts } from '@/lib/nepali-date';
import { allocateSequenceNumber } from './sequences';

export async function listQuotations(ctx: { tenantId: string; userId: string }) {
  return withTenantTx(ctx, async (tx) => {
    const rows = await tx
      .select({
        q: quotations,
        customerName: customers.name,
        customerPhone: customers.phone,
      })
      .from(quotations)
      .innerJoin(customers, eq(customers.id, quotations.customerId))
      .where(eq(quotations.tenantId, ctx.tenantId))
      .orderBy(desc(quotations.quoteDateAd), desc(quotations.createdAt));

    return rows.map(({ q, customerName, customerPhone }) => ({
      id: q.id,
      quoteNumber: q.quoteNumber,
      customerId: q.customerId,
      customerName,
      customerPhone,
      status: q.status,
      quoteDateBs: q.quoteDateBs,
      quoteDateAd: q.quoteDateAd,
      validUntilAd: q.validUntilAd,
      subtotalPaisa: q.subtotalPaisa.toString(),
      discountPaisa: q.discountPaisa.toString(),
      vatPaisa: q.vatPaisa.toString(),
      grandTotalPaisa: q.grandTotalPaisa.toString(),
      convertedInvoiceId: q.convertedInvoiceId,
    }));
  });
}

export async function getQuotationDetail(
  ctx: { tenantId: string; userId: string },
  id: string,
) {
  return withTenantTx(ctx, async (tx) => {
    const [q] = await tx
      .select()
      .from(quotations)
      .where(and(eq(quotations.id, id), eq(quotations.tenantId, ctx.tenantId)))
      .limit(1);
    if (!q) return null;
    const items = await tx
      .select()
      .from(quotationItems)
      .where(and(eq(quotationItems.tenantId, ctx.tenantId), eq(quotationItems.quotationId, id)))
      .orderBy(quotationItems.sortOrder);
    const [customer] = await tx.select().from(customers).where(eq(customers.id, q.customerId)).limit(1);
    const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1);
    return { q, items, customer, tenant };
  });
}

export async function createQuotation(
  ctx: { tenantId: string; userId: string },
  input: {
    customerId: string;
    branchId: string;
    quoteDateAd: string;
    validUntilAd?: string | null;
    pricingMode?: PricingMode;
    invoiceDiscountType?: DiscountType;
    invoiceDiscountValue?: bigint;
    terms?: string | null;
    notes?: string | null;
    lines: Array<{
      catalogItemId?: string | null;
      title: string;
      description?: string | null;
      unit: string;
      quantityMilli: bigint;
      ratePaisa: bigint;
      taxClass: TaxClass;
    }>;
    ipAddress?: string | null;
  },
) {
  return withTenantTx(ctx, async (tx, client) => {
    const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1);
    if (!tenant) throw new Error('Tenant not found');

    const fyCode = getFiscalYearForInstant(new Date(`${input.quoteDateAd}T06:00:00Z`));
    const [fy] = await tx
      .select({ id: fiscalYears.id, code: fiscalYears.code })
      .from(fiscalYears)
      .where(and(eq(fiscalYears.tenantId, ctx.tenantId), eq(fiscalYears.code, fyCode)))
      .limit(1);
    const fyRow =
      fy ??
      (
        await tx
          .select({ id: fiscalYears.id, code: fiscalYears.code })
          .from(fiscalYears)
          .where(and(eq(fiscalYears.tenantId, ctx.tenantId), eq(fiscalYears.isActive, true)))
          .limit(1)
      )[0];
    if (!fyRow) throw new Error('No active fiscal year');

    const calc = calculateInvoiceTotals({
      pricingMode: input.pricingMode ?? 'TAX_EXCLUSIVE',
      invoiceType: tenant.vatRegistered ? 'TAX_INVOICE' : 'PAN_BILL',
      vatRegistered: tenant.vatRegistered,
      invoiceDiscountType: input.invoiceDiscountType ?? 'FIXED',
      invoiceDiscountValue: input.invoiceDiscountValue ?? 0n,
      lines: input.lines.map((l) => ({
        quantityMilli: l.quantityMilli,
        ratePaisa: l.ratePaisa,
        taxClass: l.taxClass,
      })),
    });

    const seq = await allocateSequenceNumber(client, {
      tenantId: ctx.tenantId,
      fiscalYearId: fyRow.id,
      seriesCode: 'QT',
      prefix: `QT-${fyRow.code}-`,
      padding: 5,
    });
    const bsIso = formatBsIso(adToBs(input.quoteDateAd));

    const [q] = await tx
      .insert(quotations)
      .values({
        tenantId: ctx.tenantId,
        branchId: input.branchId,
        fiscalYearId: fyRow.id,
        customerId: input.customerId,
        quoteNumber: seq.formattedNumber,
        status: 'DRAFT',
        pricingMode: calc.pricingMode,
        quoteDateBs: bsIso,
        quoteDateAd: input.quoteDateAd,
        validUntilAd: input.validUntilAd || null,
        invoiceDiscountType: calc.invoiceDiscountType,
        invoiceDiscountValue: calc.invoiceDiscountValue,
        subtotalPaisa: calc.subtotalPaisa,
        discountPaisa: calc.discountPaisa,
        taxablePaisa: calc.taxablePaisa,
        exemptPaisa: calc.exemptPaisa,
        vatPaisa: calc.vatPaisa,
        grandTotalPaisa: calc.grandTotalPaisa,
        terms: input.terms?.trim() || null,
        notes: input.notes?.trim() || null,
        createdBy: ctx.userId,
      })
      .returning();
    if (!q) throw new Error('Failed to create quotation');

    await tx.insert(quotationItems).values(
      input.lines.map((l, idx) => {
        const cl = calc.lines[idx]!;
        return {
          tenantId: ctx.tenantId,
          quotationId: q.id,
          catalogItemId: l.catalogItemId || null,
          sortOrder: idx + 1,
          title: l.title.trim(),
          description: l.description?.trim() || null,
          unit: l.unit.trim() || 'Unit',
          quantityMilli: l.quantityMilli,
          ratePaisa: l.ratePaisa,
          lineDiscountType: cl.lineDiscountType,
          lineDiscountValue: cl.lineDiscountValue,
          lineDiscountPaisa: cl.lineDiscountPaisa,
          taxClass: cl.effectiveTaxClass,
          lineSubtotalPaisa: cl.lineSubtotalPaisa,
          lineVatPaisa: cl.lineVatPaisa,
          lineTotalPaisa: cl.lineTotalPaisa,
        };
      }),
    );

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'QUOTATION_CREATED',
      entityType: 'quotation',
      entityId: q.id,
      metadata: { quoteNumber: q.quoteNumber, grandTotalPaisa: q.grandTotalPaisa.toString() },
      ipAddress: input.ipAddress,
    });

    return { id: q.id, quoteNumber: q.quoteNumber };
  });
}

export async function updateQuotationStatus(
  ctx: { tenantId: string; userId: string },
  id: string,
  status: 'DRAFT' | 'SENT' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED',
  ipAddress?: string | null,
) {
  return withTenantTx(ctx, async (tx) => {
    const [existing] = await tx
      .select()
      .from(quotations)
      .where(and(eq(quotations.id, id), eq(quotations.tenantId, ctx.tenantId)))
      .limit(1);
    if (!existing) return { ok: false, error: 'NOT_FOUND' as const };
    if (existing.status === 'CONVERTED') return { ok: false, error: 'ALREADY_CONVERTED' as const };

    await tx
      .update(quotations)
      .set({ status, updatedAt: new Date() })
      .where(and(eq(quotations.id, id), eq(quotations.tenantId, ctx.tenantId)));

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'QUOTATION_STATUS_UPDATED',
      entityType: 'quotation',
      entityId: id,
      metadata: { quoteNumber: existing.quoteNumber, status },
      ipAddress,
    });
    return { ok: true as const };
  });
}

export async function duplicateQuotation(
  ctx: { tenantId: string; userId: string },
  id: string,
  ipAddress?: string | null,
) {
  const detail = await getQuotationDetail(ctx, id);
  if (!detail) return null;
  const todayAd = formatAdIso(getNepalAdParts(new Date()));
  return createQuotation(ctx, {
    customerId: detail.q.customerId,
    branchId: detail.q.branchId,
    quoteDateAd: todayAd,
    pricingMode: detail.q.pricingMode,
    invoiceDiscountType: detail.q.invoiceDiscountType,
    invoiceDiscountValue: detail.q.invoiceDiscountValue,
    terms: detail.q.terms,
    notes: detail.q.notes,
    lines: detail.items.map((it) => ({
      catalogItemId: it.catalogItemId,
      title: it.title,
      description: it.description,
      unit: it.unit,
      quantityMilli: it.quantityMilli,
      ratePaisa: it.ratePaisa,
      taxClass: it.taxClass,
    })),
    ipAddress,
  });
}

/**
 * Atomic single-conversion guard: locks quotation row FOR UPDATE so concurrent calls
 * cannot convert the same quotation into multiple draft invoices.
 */
export async function convertQuotationToInvoiceDraft(
  ctx: { tenantId: string; userId: string },
  quotationId: string,
  ipAddress?: string | null,
): Promise<
  | { ok: true; invoiceId: string }
  | { ok: false; code: 'NOT_FOUND' | 'ALREADY_CONVERTED'; message: string }
> {
  return withTenantTx(ctx, async (tx, client) => {
    const qRes = await client.query<{
      id: string;
      status: string;
      converted_invoice_id: string | null;
      branch_id: string;
      fiscal_year_id: string;
      customer_id: string;
      quote_number: string;
      pricing_mode: PricingMode;
      invoice_discount_type: DiscountType;
      invoice_discount_value: string;
      subtotal_paisa: string;
      discount_paisa: string;
      taxable_paisa: string;
      exempt_paisa: string;
      vat_paisa: string;
      grand_total_paisa: string;
      terms: string | null;
      notes: string | null;
    }>(
      `SELECT id, status, converted_invoice_id, branch_id, fiscal_year_id, customer_id, quote_number,
              pricing_mode, invoice_discount_type, invoice_discount_value::text,
              subtotal_paisa::text, discount_paisa::text, taxable_paisa::text, exempt_paisa::text,
              vat_paisa::text, grand_total_paisa::text, terms, notes
       FROM quotations WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [quotationId, ctx.tenantId],
    );

    const q = qRes.rows[0];
    if (!q) return { ok: false, code: 'NOT_FOUND', message: 'Quotation not found' };
    if (q.status === 'CONVERTED' || q.converted_invoice_id) {
      return {
        ok: false,
        code: 'ALREADY_CONVERTED',
        message: 'This quotation has already been converted to an invoice draft.',
      };
    }

    const items = await tx
      .select()
      .from(quotationItems)
      .where(and(eq(quotationItems.tenantId, ctx.tenantId), eq(quotationItems.quotationId, q.id)))
      .orderBy(quotationItems.sortOrder);

    const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1);
    const [customer] = await tx
      .select()
      .from(customers)
      .where(and(eq(customers.id, q.customer_id), eq(customers.tenantId, ctx.tenantId)))
      .limit(1);
    if (!tenant || !customer) return { ok: false, code: 'NOT_FOUND', message: 'Missing tenant or customer' };

    const todayAd = formatAdIso(getNepalAdParts(new Date()));
    const todayBs = formatBsIso(adToBs(todayAd));
    const calc = calculateInvoiceTotals({
      pricingMode: q.pricing_mode,
      invoiceType: tenant.vatRegistered ? 'TAX_INVOICE' : 'PAN_BILL',
      vatRegistered: tenant.vatRegistered,
      invoiceDiscountType: q.invoice_discount_type,
      invoiceDiscountValue: BigInt(q.invoice_discount_value),
      lines: items.map((it) => ({
        quantityMilli: it.quantityMilli,
        ratePaisa: it.ratePaisa,
        lineDiscountType: it.lineDiscountType,
        lineDiscountValue: it.lineDiscountValue,
        taxClass: it.taxClass,
      })),
    });

    const [inv] = await tx
      .insert(invoices)
      .values({
        tenantId: ctx.tenantId,
        branchId: q.branch_id,
        fiscalYearId: q.fiscal_year_id,
        customerId: q.customer_id,
        status: 'DRAFT',
        complianceMode: 'DEMO',
        invoiceType: tenant.vatRegistered ? 'TAX_INVOICE' : 'PAN_BILL',
        pricingMode: calc.pricingMode,
        taxPointMode: tenant.vatRegistered ? 'FULL_AT_INVOICE' : 'PAN_NON_VAT',
        invoiceDateBs: todayBs,
        invoiceDateAd: todayAd,
        paymentTerms: q.terms ?? 'Due within 15 days',
        referenceCode: q.quote_number,
        sourceQuotationId: q.id,
        notes: q.notes,
        invoiceDiscountType: calc.invoiceDiscountType,
        invoiceDiscountValue: calc.invoiceDiscountValue,
        subtotalPaisa: calc.subtotalPaisa,
        discountPaisa: calc.discountPaisa,
        taxablePaisa: calc.taxablePaisa,
        exemptPaisa: calc.exemptPaisa,
        vatPaisa: calc.vatPaisa,
        grandTotalPaisa: calc.grandTotalPaisa,
        amountInWords: paisaToNepaliWords(calc.grandTotalPaisa),
        buyerSnapshot: {
          name: customer.name,
          pan: customer.panVatNumber,
          address: customer.address,
          phone: customer.phone,
        },
        sellerSnapshot: {
          name: tenant.legalName,
          pan: tenant.panNumber,
          address: tenant.address,
          phone: tenant.phone,
        },
        createdBy: ctx.userId,
      })
      .returning();
    if (!inv) throw new Error('Failed to create draft invoice from quotation');

    await tx.insert(invoiceItems).values(
      items.map((it, idx) => {
        const cl = calc.lines[idx]!;
        return {
          tenantId: ctx.tenantId,
          invoiceId: inv.id,
          catalogItemId: it.catalogItemId,
          sortOrder: idx + 1,
          title: it.title,
          description: it.description,
          unit: it.unit,
          quantityMilli: it.quantityMilli,
          ratePaisa: it.ratePaisa,
          lineDiscountType: cl.lineDiscountType,
          lineDiscountValue: cl.lineDiscountValue,
          lineDiscountPaisa: cl.lineDiscountPaisa,
          allocatedInvoiceDiscountPaisa: cl.allocatedInvoiceDiscountPaisa,
          taxClass: cl.effectiveTaxClass,
          taxRateBps: cl.taxRateBps,
          lineSubtotalPaisa: cl.lineSubtotalPaisa,
          lineTaxablePaisa: cl.lineTaxablePaisa,
          lineVatPaisa: cl.lineVatPaisa,
          lineTotalPaisa: cl.lineTotalPaisa,
        };
      }),
    );

    await tx
      .update(quotations)
      .set({ status: 'CONVERTED', convertedInvoiceId: inv.id, updatedAt: new Date() })
      .where(and(eq(quotations.id, q.id), eq(quotations.tenantId, ctx.tenantId)));

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'QUOTATION_CONVERTED',
      entityType: 'quotation',
      entityId: q.id,
      metadata: { quoteNumber: q.quote_number, invoiceId: inv.id },
      ipAddress,
    });

    return { ok: true, invoiceId: inv.id };
  });
}
