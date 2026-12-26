import { and, desc, eq, gte, ilike, isNull, lte, or, sql } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import {
  creditNotes,
  customers,
  debitNotes,
  documentPrintLogs,
  fiscalYears,
  idempotencyKeys,
  invoiceItems,
  invoices,
  paymentAllocations,
  payments,
  tenants,
} from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';
import { paisaToNepaliWords } from '@/lib/amount-in-words';
import { sha256Hex } from '@/lib/crypto';
import {
  calculateInvoiceTotals,
  type DiscountType,
  type InvoiceType,
  type PricingMode,
  type TaxClass,
  type TaxPointMode,
} from '@/lib/money';
import { adToBs, formatAdIso, formatBsIso, getFiscalYearForInstant, getNepalAdParts } from '@/lib/nepali-date';

export interface InvoiceLinePayload {
  catalogItemId?: string | null;
  title: string;
  description?: string | null;
  unit: string;
  quantityMilli: bigint;
  ratePaisa: bigint;
  lineDiscountType?: DiscountType;
  lineDiscountValue?: bigint;
  taxClass: TaxClass;
}

export interface UpsertDraftInvoiceInput {
  customerId: string;
  branchId: string;
  invoiceType: InvoiceType;
  pricingMode: PricingMode;
  taxPointMode: TaxPointMode;
  invoiceDateAd: string;
  dueDateAd?: string | null;
  paymentTerms?: string | null;
  referenceCode?: string | null;
  reservationId?: string | null;
  notes?: string | null;
  invoiceDiscountType: DiscountType;
  invoiceDiscountValue: bigint;
  priorTaxedAdvanceBasePaisa?: bigint;
  priorTaxedAdvanceVatPaisa?: bigint;
  lines: InvoiceLinePayload[];
}

export type DerivedPaymentStatus = 'UNPAID' | 'PARTIAL' | 'PAID' | 'OVERDUE';
export type DerivedDocumentStatus = 'DRAFT' | 'ISSUED' | 'ADJUSTED';

export interface InvoiceListRowDto {
  id: string;
  invoiceNumber: string | null;
  status: 'DRAFT' | 'ISSUED';
  documentStatus: DerivedDocumentStatus;
  paymentStatus: DerivedPaymentStatus | null;
  complianceMode: 'DEMO' | 'INTERNAL' | 'IRD_LIVE';
  invoiceType: InvoiceType;
  customerId: string;
  customerName: string;
  invoiceDateBs: string;
  invoiceDateAd: string;
  dueDateAd: string | null;
  grandTotalPaisa: string;
  paidPaisa: string;
  adjustedDeltaPaisa: string;
  balanceDuePaisa: string;
}

export async function listInvoices(
  ctx: { tenantId: string; userId: string },
  filters: {
    search?: string;
    dateFrom?: string;
    dateTo?: string;
    status?: string;
    paymentStatus?: string;
    branchId?: string;
    page?: number;
    pageSize?: number;
  } = {},
): Promise<{ rows: InvoiceListRowDto[]; total: number; page: number; pageSize: number }> {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(5, filters.pageSize ?? 25));

  return withTenantTx(ctx, async (tx) => {
    const conditions = [eq(invoices.tenantId, ctx.tenantId)];
    if (filters.dateFrom) conditions.push(gte(invoices.invoiceDateAd, filters.dateFrom));
    if (filters.dateTo) conditions.push(lte(invoices.invoiceDateAd, filters.dateTo));
    if (filters.branchId) conditions.push(eq(invoices.branchId, filters.branchId));
    if (filters.status === 'DRAFT' || filters.status === 'ISSUED') {
      conditions.push(eq(invoices.status, filters.status));
    }
    if (filters.search?.trim()) {
      const pattern = `%${filters.search.trim()}%`;
      conditions.push(
        or(
          ilike(invoices.invoiceNumber, pattern),
          ilike(customers.name, pattern),
          ilike(customers.phone, pattern),
          ilike(invoices.referenceCode, pattern),
        )!,
      );
    }

    const rawRows = await tx
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        status: invoices.status,
        complianceMode: invoices.complianceMode,
        invoiceType: invoices.invoiceType,
        customerId: invoices.customerId,
        customerName: customers.name,
        invoiceDateBs: invoices.invoiceDateBs,
        invoiceDateAd: invoices.invoiceDateAd,
        dueDateAd: invoices.dueDateAd,
        grandTotalPaisa: invoices.grandTotalPaisa,
      })
      .from(invoices)
      .innerJoin(customers, eq(customers.id, invoices.customerId))
      .where(and(...conditions))
      .orderBy(desc(invoices.invoiceDateAd), desc(invoices.createdAt));

    const allocRows = await tx
      .select({
        invoiceId: paymentAllocations.invoiceId,
        allocatedPaisa: paymentAllocations.allocatedPaisa,
      })
      .from(paymentAllocations)
      .where(and(eq(paymentAllocations.tenantId, ctx.tenantId), isNull(paymentAllocations.reversedAt)));

    const cnRows = await tx
      .select({ invoiceId: creditNotes.originalInvoiceId, total: creditNotes.grandTotalPaisa })
      .from(creditNotes)
      .where(and(eq(creditNotes.tenantId, ctx.tenantId), eq(creditNotes.status, 'ISSUED')));

    const dnRows = await tx
      .select({ invoiceId: debitNotes.originalInvoiceId, total: debitNotes.grandTotalPaisa })
      .from(debitNotes)
      .where(and(eq(debitNotes.tenantId, ctx.tenantId), eq(debitNotes.status, 'ISSUED')));

    const paidMap = new Map<string, bigint>();
    for (const a of allocRows) {
      paidMap.set(a.invoiceId, (paidMap.get(a.invoiceId) ?? 0n) + a.allocatedPaisa);
    }
    const cnMap = new Map<string, bigint>();
    for (const cn of cnRows) {
      cnMap.set(cn.invoiceId, (cnMap.get(cn.invoiceId) ?? 0n) + cn.total);
    }
    const dnMap = new Map<string, bigint>();
    for (const dn of dnRows) {
      dnMap.set(dn.invoiceId, (dnMap.get(dn.invoiceId) ?? 0n) + dn.total);
    }

    const todayAd = formatAdIso(getNepalAdParts(new Date()));

    let mapped: InvoiceListRowDto[] = rawRows.map((r) => {
      const paid = paidMap.get(r.id) ?? 0n;
      const cn = cnMap.get(r.id) ?? 0n;
      const dn = dnMap.get(r.id) ?? 0n;
      const hasAdjustment = cn > 0n || dn > 0n;
      const adjustedTotal = r.grandTotalPaisa + dn - cn;
      const bal = adjustedTotal > paid ? adjustedTotal - paid : 0n;

      const documentStatus: DerivedDocumentStatus =
        r.status === 'DRAFT' ? 'DRAFT' : hasAdjustment ? 'ADJUSTED' : 'ISSUED';

      let paymentStatus: DerivedPaymentStatus | null = null;
      if (r.status === 'ISSUED') {
        if (bal === 0n) paymentStatus = 'PAID';
        else if (paid > 0n) paymentStatus = 'PARTIAL';
        else if (r.dueDateAd && r.dueDateAd < todayAd) paymentStatus = 'OVERDUE';
        else paymentStatus = 'UNPAID';
      }

      return {
        id: r.id,
        invoiceNumber: r.invoiceNumber,
        status: r.status,
        documentStatus,
        paymentStatus,
        complianceMode: r.complianceMode,
        invoiceType: r.invoiceType,
        customerId: r.customerId,
        customerName: r.customerName,
        invoiceDateBs: r.invoiceDateBs,
        invoiceDateAd: r.invoiceDateAd,
        dueDateAd: r.dueDateAd,
        grandTotalPaisa: r.grandTotalPaisa.toString(),
        paidPaisa: paid.toString(),
        adjustedDeltaPaisa: (dn - cn).toString(),
        balanceDuePaisa: bal.toString(),
      };
    });

    if (filters.status === 'ADJUSTED') {
      mapped = mapped.filter((r) => r.documentStatus === 'ADJUSTED');
    }
    if (
      filters.paymentStatus === 'UNPAID' ||
      filters.paymentStatus === 'PARTIAL' ||
      filters.paymentStatus === 'PAID' ||
      filters.paymentStatus === 'OVERDUE'
    ) {
      mapped = mapped.filter((r) => r.paymentStatus === filters.paymentStatus);
    }

    const total = mapped.length;
    const start = (page - 1) * pageSize;
    return { rows: mapped.slice(start, start + pageSize), total, page, pageSize };
  });
}

export async function getInvoiceDetail(
  ctx: { tenantId: string; userId: string },
  invoiceId: string,
) {
  return withTenantTx(ctx, async (tx) => {
    const [inv] = await tx
      .select()
      .from(invoices)
      .where(and(eq(invoices.id, invoiceId), eq(invoices.tenantId, ctx.tenantId)))
      .limit(1);
    if (!inv) return null;

    const items = await tx
      .select()
      .from(invoiceItems)
      .where(and(eq(invoiceItems.tenantId, ctx.tenantId), eq(invoiceItems.invoiceId, invoiceId)))
      .orderBy(invoiceItems.sortOrder);

    const allocs = await tx
      .select({
        id: paymentAllocations.id,
        paymentId: paymentAllocations.paymentId,
        allocatedPaisa: paymentAllocations.allocatedPaisa,
        allocatedAt: paymentAllocations.allocatedAt,
        reversedAt: paymentAllocations.reversedAt,
        receiptNumber: payments.receiptNumber,
        method: payments.method,
        ledgerType: payments.ledgerType,
        paymentDateBs: payments.paymentDateBs,
        paymentDateAd: payments.paymentDateAd,
      })
      .from(paymentAllocations)
      .innerJoin(payments, eq(payments.id, paymentAllocations.paymentId))
      .where(and(eq(paymentAllocations.tenantId, ctx.tenantId), eq(paymentAllocations.invoiceId, invoiceId)));

    const printLogs = await tx
      .select()
      .from(documentPrintLogs)
      .where(
        and(
          eq(documentPrintLogs.tenantId, ctx.tenantId),
          eq(documentPrintLogs.documentType, 'INVOICE'),
          eq(documentPrintLogs.documentId, invoiceId),
        ),
      )
      .orderBy(desc(documentPrintLogs.copyNumber));

    const cns = await tx
      .select()
      .from(creditNotes)
      .where(and(eq(creditNotes.tenantId, ctx.tenantId), eq(creditNotes.originalInvoiceId, invoiceId)));
    const dns = await tx
      .select()
      .from(debitNotes)
      .where(and(eq(debitNotes.tenantId, ctx.tenantId), eq(debitNotes.originalInvoiceId, invoiceId)));

    const activePaid = allocs
      .filter((a) => !a.reversedAt)
      .reduce((sum, a) => sum + a.allocatedPaisa, 0n);
    const totalCn = cns.filter((c) => c.status === 'ISSUED').reduce((s, c) => s + c.grandTotalPaisa, 0n);
    const totalDn = dns.filter((d) => d.status === 'ISSUED').reduce((s, d) => s + d.grandTotalPaisa, 0n);
    const netTotal = inv.grandTotalPaisa + totalDn - totalCn;
    const balanceDue = netTotal > activePaid ? netTotal - activePaid : 0n;

    return {
      invoice: {
        ...inv,
        sequenceNumber: inv.sequenceNumber !== null ? inv.sequenceNumber.toString() : null,
        invoiceDiscountValue: inv.invoiceDiscountValue.toString(),
        subtotalPaisa: inv.subtotalPaisa.toString(),
        discountPaisa: inv.discountPaisa.toString(),
        taxablePaisa: inv.taxablePaisa.toString(),
        exemptPaisa: inv.exemptPaisa.toString(),
        vatPaisa: inv.vatPaisa.toString(),
        priorTaxedAdvanceBasePaisa: inv.priorTaxedAdvanceBasePaisa.toString(),
        priorTaxedAdvanceVatPaisa: inv.priorTaxedAdvanceVatPaisa.toString(),
        grandTotalPaisa: inv.grandTotalPaisa.toString(),
        paidPaisa: activePaid.toString(),
        creditNotesTotalPaisa: totalCn.toString(),
        debitNotesTotalPaisa: totalDn.toString(),
        balanceDuePaisa: balanceDue.toString(),
        issuedAt: inv.issuedAt ? inv.issuedAt.toISOString() : null,
        createdAt: inv.createdAt.toISOString(),
      },
      items: items.map((it) => ({
        ...it,
        quantityMilli: it.quantityMilli.toString(),
        ratePaisa: it.ratePaisa.toString(),
        lineDiscountValue: it.lineDiscountValue.toString(),
        lineDiscountPaisa: it.lineDiscountPaisa.toString(),
        allocatedInvoiceDiscountPaisa: it.allocatedInvoiceDiscountPaisa.toString(),
        lineSubtotalPaisa: it.lineSubtotalPaisa.toString(),
        lineTaxablePaisa: it.lineTaxablePaisa.toString(),
        lineVatPaisa: it.lineVatPaisa.toString(),
        lineTotalPaisa: it.lineTotalPaisa.toString(),
      })),
      allocations: allocs.map((a) => ({
        ...a,
        allocatedPaisa: a.allocatedPaisa.toString(),
        allocatedAt: a.allocatedAt.toISOString(),
        reversedAt: a.reversedAt ? a.reversedAt.toISOString() : null,
      })),
      printLogs: printLogs.map((pl) => ({
        ...pl,
        id: pl.id.toString(),
        requestedAt: pl.requestedAt.toISOString(),
      })),
      adjustments: [
        ...cns.map((c) => ({
          id: c.id,
          type: 'CREDIT_NOTE' as const,
          noteNumber: c.noteNumber,
          status: c.status,
          reason: c.reason,
          grandTotalPaisa: c.grandTotalPaisa.toString(),
          noteDateBs: c.noteDateBs,
        })),
        ...dns.map((d) => ({
          id: d.id,
          type: 'DEBIT_NOTE' as const,
          noteNumber: d.noteNumber,
          status: d.status,
          reason: d.reason,
          grandTotalPaisa: d.grandTotalPaisa.toString(),
          noteDateBs: d.noteDateBs,
        })),
      ],
    };
  });
}

async function resolveFiscalYearId(
  tx: Parameters<Parameters<typeof withTenantTx>[1]>[0],
  tenantId: string,
  invoiceDateAd: string,
): Promise<string> {
  const fyCode = getFiscalYearForInstant(new Date(`${invoiceDateAd}T06:00:00Z`));
  const [match] = await tx
    .select({ id: fiscalYears.id })
    .from(fiscalYears)
    .where(and(eq(fiscalYears.tenantId, tenantId), eq(fiscalYears.code, fyCode)))
    .limit(1);
  if (match) return match.id;

  const [active] = await tx
    .select({ id: fiscalYears.id })
    .from(fiscalYears)
    .where(and(eq(fiscalYears.tenantId, tenantId), eq(fiscalYears.isActive, true)))
    .limit(1);
  if (!active) throw new Error('No active fiscal year configured for workspace');
  return active.id;
}

export async function createDraftInvoice(
  ctx: { tenantId: string; userId: string },
  input: UpsertDraftInvoiceInput,
  ipAddress?: string | null,
) {
  return withTenantTx(ctx, async (tx) => {
    const [tenant] = await tx
      .select()
      .from(tenants)
      .where(eq(tenants.id, ctx.tenantId))
      .limit(1);
    if (!tenant) throw new Error('Tenant not found');

    const [customer] = await tx
      .select()
      .from(customers)
      .where(and(eq(customers.id, input.customerId), eq(customers.tenantId, ctx.tenantId)))
      .limit(1);
    if (!customer) throw new Error('Customer not found in workspace');

    const fiscalYearId = await resolveFiscalYearId(tx, ctx.tenantId, input.invoiceDateAd);
    const calc = calculateInvoiceTotals({
      pricingMode: input.pricingMode,
      invoiceType: input.invoiceType,
      vatRegistered: tenant.vatRegistered,
      taxPointMode: input.taxPointMode,
      invoiceDiscountType: input.invoiceDiscountType,
      invoiceDiscountValue: input.invoiceDiscountValue,
      priorTaxedAdvanceBasePaisa: input.priorTaxedAdvanceBasePaisa ?? 0n,
      priorTaxedAdvanceVatPaisa: input.priorTaxedAdvanceVatPaisa ?? 0n,
      lines: input.lines.map((l) => ({
        quantityMilli: l.quantityMilli,
        ratePaisa: l.ratePaisa,
        lineDiscountType: l.lineDiscountType ?? 'FIXED',
        lineDiscountValue: l.lineDiscountValue ?? 0n,
        taxClass: l.taxClass,
      })),
    });

    const bsIso = formatBsIso(adToBs(input.invoiceDateAd));
    const [inv] = await tx
      .insert(invoices)
      .values({
        tenantId: ctx.tenantId,
        branchId: input.branchId,
        fiscalYearId,
        customerId: customer.id,
        status: 'DRAFT',
        complianceMode: 'DEMO',
        invoiceType: input.invoiceType,
        pricingMode: calc.pricingMode,
        taxPointMode: input.taxPointMode,
        invoiceDateBs: bsIso,
        invoiceDateAd: input.invoiceDateAd,
        dueDateAd: input.dueDateAd || null,
        paymentTerms: input.paymentTerms?.trim() || null,
        referenceCode: input.referenceCode?.trim() || null,
        reservationId: input.reservationId || null,
        notes: input.notes?.trim() || null,
        invoiceDiscountType: calc.invoiceDiscountType,
        invoiceDiscountValue: calc.invoiceDiscountValue,
        subtotalPaisa: calc.subtotalPaisa,
        discountPaisa: calc.discountPaisa,
        taxablePaisa: calc.taxablePaisa,
        exemptPaisa: calc.exemptPaisa,
        vatPaisa: calc.vatPaisa,
        priorTaxedAdvanceBasePaisa: calc.priorTaxedAdvanceBasePaisa,
        priorTaxedAdvanceVatPaisa: calc.priorTaxedAdvanceVatPaisa,
        grandTotalPaisa: calc.grandTotalPaisa,
        amountInWords: paisaToNepaliWords(calc.grandTotalPaisa),
        buyerSnapshot: {
          name: customer.name,
          pan: customer.panVatNumber,
          address: customer.address,
          phone: customer.phone,
          email: customer.email,
        },
        sellerSnapshot: {
          name: tenant.legalName,
          displayName: tenant.displayName,
          pan: tenant.panNumber,
          address: tenant.address,
          phone: tenant.phone,
          email: tenant.email,
        },
        createdBy: ctx.userId,
      })
      .returning();

    if (!inv) throw new Error('Failed to create draft invoice');

    await tx.insert(invoiceItems).values(
      input.lines.map((line, idx) => {
        const cl = calc.lines[idx]!;
        return {
          tenantId: ctx.tenantId,
          invoiceId: inv.id,
          catalogItemId: line.catalogItemId || null,
          sortOrder: idx + 1,
          title: line.title.trim(),
          description: line.description?.trim() || null,
          unit: line.unit.trim() || 'Unit',
          quantityMilli: line.quantityMilli,
          ratePaisa: line.ratePaisa,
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

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'INVOICE_DRAFT_CREATED',
      entityType: 'invoice',
      entityId: inv.id,
      metadata: { grandTotalPaisa: inv.grandTotalPaisa.toString(), customerId: customer.id },
      ipAddress,
    });

    return { id: inv.id, grandTotalPaisa: inv.grandTotalPaisa.toString() };
  });
}

export async function updateDraftInvoice(
  ctx: { tenantId: string; userId: string },
  invoiceId: string,
  input: UpsertDraftInvoiceInput,
  ipAddress?: string | null,
) {
  return withTenantTx(ctx, async (tx) => {
    const [existing] = await tx
      .select({ id: invoices.id, status: invoices.status })
      .from(invoices)
      .where(and(eq(invoices.id, invoiceId), eq(invoices.tenantId, ctx.tenantId)))
      .limit(1);

    if (!existing) return { error: 'NOT_FOUND' as const };
    if (existing.status === 'ISSUED') return { error: 'IMMUTABLE' as const };

    const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1);
    const [customer] = await tx
      .select()
      .from(customers)
      .where(and(eq(customers.id, input.customerId), eq(customers.tenantId, ctx.tenantId)))
      .limit(1);
    if (!tenant || !customer) return { error: 'NOT_FOUND' as const };

    const fiscalYearId = await resolveFiscalYearId(tx, ctx.tenantId, input.invoiceDateAd);
    const calc = calculateInvoiceTotals({
      pricingMode: input.pricingMode,
      invoiceType: input.invoiceType,
      vatRegistered: tenant.vatRegistered,
      taxPointMode: input.taxPointMode,
      invoiceDiscountType: input.invoiceDiscountType,
      invoiceDiscountValue: input.invoiceDiscountValue,
      priorTaxedAdvanceBasePaisa: input.priorTaxedAdvanceBasePaisa ?? 0n,
      priorTaxedAdvanceVatPaisa: input.priorTaxedAdvanceVatPaisa ?? 0n,
      lines: input.lines.map((l) => ({
        quantityMilli: l.quantityMilli,
        ratePaisa: l.ratePaisa,
        lineDiscountType: l.lineDiscountType ?? 'FIXED',
        lineDiscountValue: l.lineDiscountValue ?? 0n,
        taxClass: l.taxClass,
      })),
    });

    const bsIso = formatBsIso(adToBs(input.invoiceDateAd));
    await tx
      .update(invoices)
      .set({
        branchId: input.branchId,
        fiscalYearId,
        customerId: customer.id,
        invoiceType: input.invoiceType,
        pricingMode: calc.pricingMode,
        taxPointMode: input.taxPointMode,
        invoiceDateBs: bsIso,
        invoiceDateAd: input.invoiceDateAd,
        dueDateAd: input.dueDateAd || null,
        paymentTerms: input.paymentTerms?.trim() || null,
        referenceCode: input.referenceCode?.trim() || null,
        reservationId: input.reservationId || null,
        notes: input.notes?.trim() || null,
        invoiceDiscountType: calc.invoiceDiscountType,
        invoiceDiscountValue: calc.invoiceDiscountValue,
        subtotalPaisa: calc.subtotalPaisa,
        discountPaisa: calc.discountPaisa,
        taxablePaisa: calc.taxablePaisa,
        exemptPaisa: calc.exemptPaisa,
        vatPaisa: calc.vatPaisa,
        priorTaxedAdvanceBasePaisa: calc.priorTaxedAdvanceBasePaisa,
        priorTaxedAdvanceVatPaisa: calc.priorTaxedAdvanceVatPaisa,
        grandTotalPaisa: calc.grandTotalPaisa,
        amountInWords: paisaToNepaliWords(calc.grandTotalPaisa),
        buyerSnapshot: {
          name: customer.name,
          pan: customer.panVatNumber,
          address: customer.address,
          phone: customer.phone,
          email: customer.email,
        },
        sellerSnapshot: {
          name: tenant.legalName,
          displayName: tenant.displayName,
          pan: tenant.panNumber,
          address: tenant.address,
          phone: tenant.phone,
          email: tenant.email,
        },
      })
      .where(and(eq(invoices.id, invoiceId), eq(invoices.tenantId, ctx.tenantId)));

    await tx
      .delete(invoiceItems)
      .where(and(eq(invoiceItems.tenantId, ctx.tenantId), eq(invoiceItems.invoiceId, invoiceId)));

    await tx.insert(invoiceItems).values(
      input.lines.map((line, idx) => {
        const cl = calc.lines[idx]!;
        return {
          tenantId: ctx.tenantId,
          invoiceId,
          catalogItemId: line.catalogItemId || null,
          sortOrder: idx + 1,
          title: line.title.trim(),
          description: line.description?.trim() || null,
          unit: line.unit.trim() || 'Unit',
          quantityMilli: line.quantityMilli,
          ratePaisa: line.ratePaisa,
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

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'INVOICE_DRAFT_UPDATED',
      entityType: 'invoice',
      entityId: invoiceId,
      metadata: { grandTotalPaisa: calc.grandTotalPaisa.toString() },
      ipAddress,
    });

    return { id: invoiceId, grandTotalPaisa: calc.grandTotalPaisa.toString() };
  });
}

export async function deleteDraftInvoice(
  ctx: { tenantId: string; userId: string },
  invoiceId: string,
  ipAddress?: string | null,
): Promise<{ deleted: boolean; error?: 'NOT_FOUND' | 'IMMUTABLE' }> {
  return withTenantTx(ctx, async (tx) => {
    const [existing] = await tx
      .select({ id: invoices.id, status: invoices.status })
      .from(invoices)
      .where(and(eq(invoices.id, invoiceId), eq(invoices.tenantId, ctx.tenantId)))
      .limit(1);
    if (!existing) return { deleted: false, error: 'NOT_FOUND' };
    if (existing.status === 'ISSUED') return { deleted: false, error: 'IMMUTABLE' };

    await tx
      .delete(invoiceItems)
      .where(and(eq(invoiceItems.tenantId, ctx.tenantId), eq(invoiceItems.invoiceId, invoiceId)));
    await tx
      .delete(invoices)
      .where(and(eq(invoices.id, invoiceId), eq(invoices.tenantId, ctx.tenantId)));

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'INVOICE_DRAFT_DELETED',
      entityType: 'invoice',
      entityId: invoiceId,
      ipAddress,
    });
    return { deleted: true };
  });
}

/**
 * Concurrency-safe, idempotent transactional invoice issuance.
 * Locks `document_sequences` row FOR UPDATE so concurrent calls never collide or leave gaps.
 * Strictly forces DEMO compliance mode unless COMPLIANCE_IRD_LISTING_APPROVED === 'true'.
 */
export async function issueInvoice(
  ctx: { tenantId: string; userId: string },
  invoiceId: string,
  options: {
    idempotencyKey?: string;
    allocateAdvances?: Array<{ paymentId: string; amountPaisa: bigint }>;
    ipAddress?: string | null;
  } = {},
): Promise<
  | { ok: true; invoiceId: string; invoiceNumber: string; complianceMode: 'DEMO' | 'IRD_LIVE'; replayed?: boolean }
  | { ok: false; code: 'NOT_FOUND' | 'ALREADY_ISSUED' | 'NO_ITEMS' | 'COMPLIANCE_BLOCK'; message: string }
> {
  const irdApproved = process.env.COMPLIANCE_IRD_LISTING_APPROVED === 'true';

  return withTenantTx(ctx, async (tx, client) => {
    const idemKey = options.idempotencyKey?.trim();
    if (idemKey) {
      const [prev] = await tx
        .select()
        .from(idempotencyKeys)
        .where(and(eq(idempotencyKeys.tenantId, ctx.tenantId), eq(idempotencyKeys.key, idemKey)))
        .limit(1);
      if (prev?.responseBody) {
        const body = prev.responseBody as {
          invoiceId: string;
          invoiceNumber: string;
          complianceMode: 'DEMO' | 'IRD_LIVE';
        };
        return { ok: true, ...body, replayed: true };
      }
    }

    const [inv] = await tx
      .select()
      .from(invoices)
      .where(and(eq(invoices.id, invoiceId), eq(invoices.tenantId, ctx.tenantId)))
      .limit(1);
    if (!inv) return { ok: false, code: 'NOT_FOUND', message: 'Invoice not found' };

    if (inv.status === 'ISSUED') {
      return {
        ok: false,
        code: 'ALREADY_ISSUED',
        message: `Invoice ${inv.invoiceNumber} has already been issued and is immutable.`,
      };
    }

    const itemCountRes = await tx
      .select({ cnt: sql<number>`count(*)::int` })
      .from(invoiceItems)
      .where(and(eq(invoiceItems.tenantId, ctx.tenantId), eq(invoiceItems.invoiceId, invoiceId)));
    if ((itemCountRes[0]?.cnt ?? 0) === 0) {
      return { ok: false, code: 'NO_ITEMS', message: 'Cannot issue an invoice with zero line items.' };
    }

    const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1);
    const [customer] = await tx
      .select()
      .from(customers)
      .where(and(eq(customers.id, inv.customerId), eq(customers.tenantId, ctx.tenantId)))
      .limit(1);
    const [fy] = await tx
      .select()
      .from(fiscalYears)
      .where(and(eq(fiscalYears.id, inv.fiscalYearId), eq(fiscalYears.tenantId, ctx.tenantId)))
      .limit(1);
    if (!tenant || !customer || !fy) {
      return { ok: false, code: 'NOT_FOUND', message: 'Missing workspace, customer, or fiscal year.' };
    }

    // Hard compliance gate: never issue IRD_LIVE while COMPLIANCE_IRD_LISTING_APPROVED !== 'true'
    const complianceMode: 'DEMO' | 'IRD_LIVE' =
      irdApproved && tenant.complianceMode === 'IRD_LIVE' ? 'IRD_LIVE' : 'DEMO';
    const seriesCode = complianceMode === 'IRD_LIVE' ? 'INV' : 'DEMO';
    const prefix = `${seriesCode}-${fy.code}-`;

    // Ensure sequence row exists then lock it FOR UPDATE
    await client.query(
      `INSERT INTO document_sequences (tenant_id, fiscal_year_id, series_code, prefix, next_number, padding)
       VALUES ($1, $2, $3, $4, 1, 6)
       ON CONFLICT (tenant_id, fiscal_year_id, series_code) DO NOTHING`,
      [ctx.tenantId, fy.id, seriesCode, prefix],
    );

    const seqRes = await client.query<{ next_number: string; prefix: string; padding: number }>(
      `SELECT next_number::text, prefix, padding
       FROM document_sequences
       WHERE tenant_id = $1 AND fiscal_year_id = $2 AND series_code = $3
       FOR UPDATE`,
      [ctx.tenantId, fy.id, seriesCode],
    );
    const seqRow = seqRes.rows[0];
    if (!seqRow) throw new Error('Failed to lock document sequence');

    const seqNum = BigInt(seqRow.next_number);
    const invoiceNumber = `${seqRow.prefix}${seqNum.toString().padStart(seqRow.padding, '0')}`;

    await tx
      .update(invoices)
      .set({
        status: 'ISSUED',
        complianceMode,
        seriesCode,
        sequenceNumber: seqNum,
        invoiceNumber,
        buyerSnapshot: {
          name: customer.name,
          pan: customer.panVatNumber,
          address: customer.address,
          phone: customer.phone,
          email: customer.email,
        },
        sellerSnapshot: {
          name: tenant.legalName,
          displayName: tenant.displayName,
          pan: tenant.panNumber,
          address: tenant.address,
          phone: tenant.phone,
          email: tenant.email,
        },
        issuedAt: new Date(),
        issuedBy: ctx.userId,
      })
      .where(and(eq(invoices.id, invoiceId), eq(invoices.tenantId, ctx.tenantId)));

    await client.query(
      `UPDATE document_sequences SET next_number = $1
       WHERE tenant_id = $2 AND fiscal_year_id = $3 AND series_code = $4`,
      [(seqNum + 1n).toString(), ctx.tenantId, fy.id, seriesCode],
    );

    // Optional atomic advance allocations (guarded by ownership check + balance cap + PostgreSQL row-locked trigger!)
    if (options.allocateAdvances?.length) {
      let totalRequested = 0n;
      for (const alloc of options.allocateAdvances) {
        if (alloc.amountPaisa <= 0n) continue;
        totalRequested += alloc.amountPaisa;
        const [payRow] = await tx
          .select({ id: payments.id, customerId: payments.customerId })
          .from(payments)
          .where(and(eq(payments.id, alloc.paymentId), eq(payments.tenantId, ctx.tenantId)))
          .limit(1);
        if (!payRow || payRow.customerId !== inv.customerId) {
          throw new Error('Selected advance payment does not belong to this customer in the workspace.');
        }
      }
      if (totalRequested > inv.grandTotalPaisa) {
        throw new Error('Allocated advances exceed the invoice grand total.');
      }

      for (const alloc of options.allocateAdvances) {
        if (alloc.amountPaisa <= 0n) continue;
        await tx.insert(paymentAllocations).values({
          tenantId: ctx.tenantId,
          paymentId: alloc.paymentId,
          invoiceId,
          allocatedPaisa: alloc.amountPaisa,
          allocatedBy: ctx.userId,
        });
      }
    }

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'INVOICE_ISSUED',
      entityType: 'invoice',
      entityId: invoiceId,
      metadata: {
        invoiceNumber,
        complianceMode,
        grandTotalPaisa: inv.grandTotalPaisa.toString(),
      },
      ipAddress: options.ipAddress,
    });

    const payload = { invoiceId, invoiceNumber, complianceMode };
    if (idemKey) {
      await tx.insert(idempotencyKeys).values({
        tenantId: ctx.tenantId,
        key: idemKey,
        endpoint: `/api/invoices/${invoiceId}/issue`,
        requestHash: sha256Hex(`${invoiceId}:${seriesCode}`),
        statusCode: 200,
        responseBody: payload,
        expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
      });
    }

    return { ok: true, ...payload };
  });
}

/**
 * Records an append-only print/reprint request and returns the copy label
 * ("ORIGINAL", "COPY OF ORIGINAL (1)", ...). Never claims physical output success.
 */
export async function recordPrintRequest(
  ctx: { tenantId: string; userId: string },
  params: {
    documentType: 'INVOICE' | 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'RECEIPT' | 'QUOTATION';
    documentId: string;
    format: 'A4' | 'THERMAL_80MM';
    isDraft?: boolean;
    ipAddress?: string | null;
  },
): Promise<{ copyNumber: number; copyLabel: string }> {
  if (params.isDraft) {
    return { copyNumber: 0, copyLabel: 'DRAFT PREVIEW' };
  }

  return withTenantTx(ctx, async (tx, client) => {
    // Advisory lock per document serializes concurrent copy_number assignments
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `${ctx.tenantId}:${params.documentType}:${params.documentId}`,
    ]);

    const res = await client.query<{ max_copy: number }>(
      `SELECT COALESCE(MAX(copy_number), 0)::int AS max_copy
       FROM document_print_logs
       WHERE tenant_id = $1 AND document_type = $2 AND document_id = $3`,
      [ctx.tenantId, params.documentType, params.documentId],
    );
    const nextCopy = (res.rows[0]?.max_copy ?? 0) + 1;
    const copyLabel = nextCopy === 1 ? 'ORIGINAL' : `COPY OF ORIGINAL (${nextCopy - 1})`;

    await tx.insert(documentPrintLogs).values({
      tenantId: ctx.tenantId,
      documentType: params.documentType,
      documentId: params.documentId,
      copyNumber: nextCopy,
      copyLabel,
      format: params.format,
      requestedBy: ctx.userId,
      ipAddress: params.ipAddress ?? null,
    });

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: nextCopy === 1 ? 'DOCUMENT_PRINTED_ORIGINAL' : 'DOCUMENT_REPRINTED',
      entityType: params.documentType.toLowerCase(),
      entityId: params.documentId,
      metadata: { copyNumber: nextCopy, copyLabel, format: params.format },
      ipAddress: params.ipAddress,
    });

    return { copyNumber: nextCopy, copyLabel };
  });
}
