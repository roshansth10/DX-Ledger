import { and, desc, eq, gte, ilike, isNull, lte, or } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import {
  fiscalYears,
  purchaseItems,
  purchases,
  vendorPayments,
  vendors,
} from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';
import { type TaxClass } from '@/lib/money';
import { adToBs, formatBsIso, getFiscalYearForInstant } from '@/lib/nepali-date';
import { allocateSequenceNumber } from './sequences';
import type { PaymentMethod } from './payments';

function roundDivHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new Error('Denominator must be positive');
  const negative = numerator < 0n;
  const abs = negative ? -numerator : numerator;
  const q = abs / denominator;
  const r = abs % denominator;
  const rounded = r * 2n >= denominator ? q + 1n : q;
  return negative ? -rounded : rounded;
}

export interface PurchaseLineInput {
  description: string;
  unit: string;
  quantityMilli: bigint;
  ratePaisa: bigint;
  taxClass: TaxClass;
}

export interface PurchaseListRowDto {
  id: string;
  vendorId: string;
  vendorName: string;
  vendorPan: string | null;
  supplierInvoiceNo: string;
  purchaseDateBs: string;
  purchaseDateAd: string;
  dueDateAd: string | null;
  subtotalPaisa: string;
  taxablePaisa: string;
  exemptPaisa: string;
  vatPaisa: string;
  totalPaisa: string;
  paidPaisa: string;
  outstandingPaisa: string;
  paymentStatus: 'UNPAID' | 'PARTIAL' | 'PAID';
  notes: string | null;
}

export async function listPurchases(
  ctx: { tenantId: string; userId: string },
  filters: {
    search?: string;
    vendorId?: string;
    dateFrom?: string;
    dateTo?: string;
  } = {},
): Promise<{
  rows: PurchaseListRowDto[];
  summary: {
    totalPurchasesPaisa: string;
    totalVatPaisa: string;
    totalPaidPaisa: string;
    totalPayablePaisa: string;
  };
}> {
  return withTenantTx(ctx, async (tx) => {
    const conds = [eq(purchases.tenantId, ctx.tenantId)];
    if (filters.vendorId) conds.push(eq(purchases.vendorId, filters.vendorId));
    if (filters.dateFrom) conds.push(gte(purchases.purchaseDateAd, filters.dateFrom));
    if (filters.dateTo) conds.push(lte(purchases.purchaseDateAd, filters.dateTo));
    if (filters.search?.trim()) {
      const p = `%${filters.search.trim()}%`;
      conds.push(or(ilike(purchases.supplierInvoiceNo, p), ilike(vendors.name, p))!);
    }

    const rows = await tx
      .select({
        p: purchases,
        vendorName: vendors.name,
        vendorPan: vendors.panVatNumber,
      })
      .from(purchases)
      .innerJoin(vendors, eq(vendors.id, purchases.vendorId))
      .where(and(...conds))
      .orderBy(desc(purchases.purchaseDateAd), desc(purchases.createdAt));

    const vpRows = await tx
      .select({
        purchaseId: vendorPayments.purchaseId,
        amountPaisa: vendorPayments.amountPaisa,
      })
      .from(vendorPayments)
      .where(and(eq(vendorPayments.tenantId, ctx.tenantId), isNull(vendorPayments.reversedAt)));

    const paidByPur = new Map<string, bigint>();
    for (const vp of vpRows) {
      if (!vp.purchaseId) continue;
      paidByPur.set(vp.purchaseId, (paidByPur.get(vp.purchaseId) ?? 0n) + vp.amountPaisa);
    }

    let sumTotal = 0n;
    let sumVat = 0n;
    let sumPaid = 0n;
    let sumPayable = 0n;

    const mapped: PurchaseListRowDto[] = rows.map(({ p, vendorName, vendorPan }) => {
      const paid = paidByPur.get(p.id) ?? 0n;
      const out = p.totalPaisa > paid ? p.totalPaisa - paid : 0n;
      const status: 'UNPAID' | 'PARTIAL' | 'PAID' =
        out === 0n ? 'PAID' : paid > 0n ? 'PARTIAL' : 'UNPAID';

      sumTotal += p.totalPaisa;
      sumVat += p.vatPaisa;
      sumPaid += paid;
      sumPayable += out;

      return {
        id: p.id,
        vendorId: p.vendorId,
        vendorName,
        vendorPan,
        supplierInvoiceNo: p.supplierInvoiceNo,
        purchaseDateBs: p.purchaseDateBs,
        purchaseDateAd: p.purchaseDateAd,
        dueDateAd: p.dueDateAd,
        subtotalPaisa: p.subtotalPaisa.toString(),
        taxablePaisa: p.taxablePaisa.toString(),
        exemptPaisa: p.exemptPaisa.toString(),
        vatPaisa: p.vatPaisa.toString(),
        totalPaisa: p.totalPaisa.toString(),
        paidPaisa: paid.toString(),
        outstandingPaisa: out.toString(),
        paymentStatus: status,
        notes: p.notes,
      };
    });

    return {
      rows: mapped,
      summary: {
        totalPurchasesPaisa: sumTotal.toString(),
        totalVatPaisa: sumVat.toString(),
        totalPaidPaisa: sumPaid.toString(),
        totalPayablePaisa: sumPayable.toString(),
      },
    };
  });
}

export async function createPurchase(
  ctx: { tenantId: string; userId: string },
  input: {
    branchId: string;
    vendorId: string;
    supplierInvoiceNo: string;
    purchaseDateAd: string;
    dueDateAd?: string | null;
    notes?: string | null;
    attachmentPath?: string | null;
    lines: PurchaseLineInput[];
  },
  ipAddress?: string | null,
): Promise<
  | { ok: true; id: string; totalPaisa: string }
  | { ok: false; code: 'DUPLICATE_BILL' | 'NOT_FOUND' | 'INVALID'; message: string }
> {
  const billNo = input.supplierInvoiceNo.trim();
  if (!billNo) return { ok: false, code: 'INVALID', message: 'Supplier invoice number is required.' };
  if (!input.lines.length) {
    return { ok: false, code: 'INVALID', message: 'At least one purchase line item is required.' };
  }

  return withTenantTx(ctx, async (tx) => {
    const [vendor] = await tx
      .select()
      .from(vendors)
      .where(and(eq(vendors.id, input.vendorId), eq(vendors.tenantId, ctx.tenantId)))
      .limit(1);
    if (!vendor) return { ok: false, code: 'NOT_FOUND', message: 'Vendor not found.' };

    const [dup] = await tx
      .select({ id: purchases.id })
      .from(purchases)
      .where(
        and(
          eq(purchases.tenantId, ctx.tenantId),
          eq(purchases.vendorId, input.vendorId),
          eq(purchases.supplierInvoiceNo, billNo),
        ),
      )
      .limit(1);
    if (dup) {
      return {
        ok: false,
        code: 'DUPLICATE_BILL',
        message: `Supplier invoice "${billNo}" is already recorded for ${vendor.name}.`,
      };
    }

    const fyCode = getFiscalYearForInstant(new Date(`${input.purchaseDateAd}T06:00:00Z`));
    const [fy] = await tx
      .select({ id: fiscalYears.id })
      .from(fiscalYears)
      .where(and(eq(fiscalYears.tenantId, ctx.tenantId), eq(fiscalYears.code, fyCode)))
      .limit(1);
    const activeFy =
      fy ??
      (
        await tx
          .select({ id: fiscalYears.id })
          .from(fiscalYears)
          .where(and(eq(fiscalYears.tenantId, ctx.tenantId), eq(fiscalYears.isActive, true)))
          .limit(1)
      )[0];
    if (!activeFy) throw new Error('No active fiscal year configured');

    let subtotal = 0n;
    let taxable = 0n;
    let exempt = 0n;
    let vat = 0n;

    const computedLines = input.lines.map((l, idx) => {
      const lineSub = roundDivHalfUp(l.quantityMilli * l.ratePaisa, 1000n);
      const isTaxable = l.taxClass === 'TAXABLE_13';
      const lineVat = isTaxable ? roundDivHalfUp(lineSub * 1300n, 10000n) : 0n;
      subtotal += lineSub;
      if (isTaxable) taxable += lineSub;
      else exempt += lineSub;
      vat += lineVat;
      return {
        sortOrder: idx + 1,
        description: l.description.trim(),
        unit: l.unit.trim() || 'Unit',
        quantityMilli: l.quantityMilli,
        ratePaisa: l.ratePaisa,
        taxClass: l.taxClass,
        lineSubtotalPaisa: lineSub,
        lineVatPaisa: lineVat,
        lineTotalPaisa: lineSub + lineVat,
      };
    });

    const total = subtotal + vat;
    const bsIso = formatBsIso(adToBs(input.purchaseDateAd));

    const [created] = await tx
      .insert(purchases)
      .values({
        tenantId: ctx.tenantId,
        branchId: input.branchId,
        fiscalYearId: activeFy.id,
        vendorId: vendor.id,
        supplierInvoiceNo: billNo,
        purchaseDateBs: bsIso,
        purchaseDateAd: input.purchaseDateAd,
        dueDateAd: input.dueDateAd || null,
        subtotalPaisa: subtotal,
        taxablePaisa: taxable,
        exemptPaisa: exempt,
        vatPaisa: vat,
        totalPaisa: total,
        notes: input.notes?.trim() || null,
        attachmentPath: input.attachmentPath || null,
        recordedBy: ctx.userId,
      })
      .returning();

    await tx.insert(purchaseItems).values(
      computedLines.map((cl) => ({
        tenantId: ctx.tenantId,
        purchaseId: created!.id,
        ...cl,
      })),
    );

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'PURCHASE_RECORDED',
      entityType: 'purchase',
      entityId: created!.id,
      metadata: {
        vendorName: vendor.name,
        supplierInvoiceNo: billNo,
        totalPaisa: total.toString(),
        vatPaisa: vat.toString(),
      },
      ipAddress,
    });

    return { ok: true, id: created!.id, totalPaisa: total.toString() };
  });
}

export async function listVendorPayments(
  ctx: { tenantId: string; userId: string },
  filters: { vendorId?: string } = {},
) {
  return withTenantTx(ctx, async (tx) => {
    const conds = [eq(vendorPayments.tenantId, ctx.tenantId)];
    if (filters.vendorId) conds.push(eq(vendorPayments.vendorId, filters.vendorId));

    const rows = await tx
      .select({
        vp: vendorPayments,
        vendorName: vendors.name,
        supplierInvoiceNo: purchases.supplierInvoiceNo,
      })
      .from(vendorPayments)
      .innerJoin(vendors, eq(vendors.id, vendorPayments.vendorId))
      .leftJoin(purchases, eq(purchases.id, vendorPayments.purchaseId))
      .where(and(...conds))
      .orderBy(desc(vendorPayments.paymentDateAd), desc(vendorPayments.createdAt));

    return rows.map(({ vp, vendorName, supplierInvoiceNo }) => ({
      id: vp.id,
      voucherNumber: vp.voucherNumber,
      vendorId: vp.vendorId,
      vendorName,
      purchaseId: vp.purchaseId,
      supplierInvoiceNo,
      amountPaisa: vp.amountPaisa.toString(),
      method: vp.method,
      paymentDateBs: vp.paymentDateBs,
      paymentDateAd: vp.paymentDateAd,
      referenceNo: vp.referenceNo,
      notes: vp.notes,
      reversedAt: vp.reversedAt ? vp.reversedAt.toISOString() : null,
      reversalReason: vp.reversalReason,
    }));
  });
}

export async function recordVendorPayment(
  ctx: { tenantId: string; userId: string },
  input: {
    branchId: string;
    vendorId: string;
    purchaseId?: string | null;
    amountPaisa: bigint;
    method: PaymentMethod;
    paymentDateAd: string;
    referenceNo?: string | null;
    notes?: string | null;
  },
  ipAddress?: string | null,
) {
  if (input.amountPaisa <= 0n) throw new Error('Payment amount must be greater than zero');

  return withTenantTx(ctx, async (tx, client) => {
    const [vendor] = await tx
      .select()
      .from(vendors)
      .where(and(eq(vendors.id, input.vendorId), eq(vendors.tenantId, ctx.tenantId)))
      .limit(1);
    if (!vendor) throw new Error('Vendor not found');

    if (input.purchaseId) {
      const [pur] = await tx
        .select()
        .from(purchases)
        .where(
          and(
            eq(purchases.id, input.purchaseId),
            eq(purchases.tenantId, ctx.tenantId),
            eq(purchases.vendorId, input.vendorId),
          ),
        )
        .limit(1);
      if (!pur) throw new Error('Purchase bill not found for this vendor');

      const existing = await tx
        .select({ amountPaisa: vendorPayments.amountPaisa })
        .from(vendorPayments)
        .where(
          and(
            eq(vendorPayments.tenantId, ctx.tenantId),
            eq(vendorPayments.purchaseId, pur.id),
            isNull(vendorPayments.reversedAt),
          ),
        );
      const alreadyPaid = existing.reduce((s, r) => s + r.amountPaisa, 0n);
      const remaining = pur.totalPaisa - alreadyPaid;
      if (input.amountPaisa > remaining) {
        throw new Error('Payment exceeds the remaining payable balance on this purchase bill.');
      }
    }

    const fyCode = getFiscalYearForInstant(new Date(`${input.paymentDateAd}T06:00:00Z`));
    const [fy] = await tx
      .select({ id: fiscalYears.id, code: fiscalYears.code })
      .from(fiscalYears)
      .where(and(eq(fiscalYears.tenantId, ctx.tenantId), eq(fiscalYears.code, fyCode)))
      .limit(1);
    const activeFy =
      fy ??
      (
        await tx
          .select({ id: fiscalYears.id, code: fiscalYears.code })
          .from(fiscalYears)
          .where(and(eq(fiscalYears.tenantId, ctx.tenantId), eq(fiscalYears.isActive, true)))
          .limit(1)
      )[0];
    if (!activeFy) throw new Error('No active fiscal year configured');

    const seq = await allocateSequenceNumber(client, {
      tenantId: ctx.tenantId,
      fiscalYearId: activeFy.id,
      seriesCode: 'VPV',
      prefix: `VPV-${activeFy.code}-`,
      padding: 4,
    });

    const bsIso = formatBsIso(adToBs(input.paymentDateAd));
    const [created] = await tx
      .insert(vendorPayments)
      .values({
        tenantId: ctx.tenantId,
        branchId: input.branchId,
        fiscalYearId: activeFy.id,
        vendorId: vendor.id,
        purchaseId: input.purchaseId || null,
        voucherNumber: seq.formattedNumber,
        amountPaisa: input.amountPaisa,
        method: input.method,
        paymentDateBs: bsIso,
        paymentDateAd: input.paymentDateAd,
        referenceNo: input.referenceNo?.trim() || null,
        notes: input.notes?.trim() || null,
        recordedBy: ctx.userId,
      })
      .returning();

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'VENDOR_PAYMENT_RECORDED',
      entityType: 'vendor_payment',
      entityId: created!.id,
      metadata: {
        voucherNumber: created!.voucherNumber,
        vendorName: vendor.name,
        amountPaisa: input.amountPaisa.toString(),
        method: input.method,
      },
      ipAddress,
    });

    return { id: created!.id, voucherNumber: created!.voucherNumber };
  });
}

export async function reverseVendorPayment(
  ctx: { tenantId: string; userId: string },
  id: string,
  reason: string,
  ipAddress?: string | null,
) {
  if (!reason.trim()) throw new Error('Reversal reason is mandatory');
  return withTenantTx(ctx, async (tx) => {
    const [existing] = await tx
      .select()
      .from(vendorPayments)
      .where(and(eq(vendorPayments.id, id), eq(vendorPayments.tenantId, ctx.tenantId)))
      .limit(1);
    if (!existing) return { ok: false, error: 'NOT_FOUND' as const };
    if (existing.reversedAt) return { ok: false, error: 'ALREADY_REVERSED' as const };

    await tx
      .update(vendorPayments)
      .set({ reversedAt: new Date(), reversalReason: reason.trim() })
      .where(and(eq(vendorPayments.id, id), eq(vendorPayments.tenantId, ctx.tenantId)));

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'VENDOR_PAYMENT_REVERSED',
      entityType: 'vendor_payment',
      entityId: id,
      metadata: { voucherNumber: existing.voucherNumber, reason: reason.trim() },
      ipAddress,
    });
    return { ok: true as const };
  });
}
