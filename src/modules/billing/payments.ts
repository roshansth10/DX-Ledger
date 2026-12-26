import { and, desc, eq, gte, ilike, isNull, lte, or } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import {
  creditNotes,
  customers,
  debitNotes,
  fiscalYears,
  idempotencyKeys,
  invoices,
  paymentAllocations,
  payments,
  tenants,
} from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';
import { sha256Hex } from '@/lib/crypto';
import { adToBs, formatBsIso, getFiscalYearForInstant } from '@/lib/nepali-date';
import { allocateSequenceNumber } from './sequences';

export type PaymentLedgerType =
  | 'RECEIVABLE_PAYMENT'
  | 'CUSTOMER_ADVANCE'
  | 'SECURITY_DEPOSIT'
  | 'REFUND';

export type PaymentMethod =
  | 'CASH'
  | 'BANK_TRANSFER'
  | 'FONEPAY_QR'
  | 'ESEWA'
  | 'KHALTI'
  | 'CARD'
  | 'CHEQUE'
  | 'OTHER';

export interface PaymentListRowDto {
  id: string;
  receiptNumber: string;
  customerId: string;
  customerName: string;
  ledgerType: PaymentLedgerType;
  method: PaymentMethod;
  otherMethodLabel: string | null;
  amountPaisa: string;
  allocatedPaisa: string;
  unallocatedPaisa: string;
  taxAlreadyAccounted: boolean;
  taxBasePaisa: string;
  taxVatPaisa: string;
  paymentDateBs: string;
  paymentDateAd: string;
  referenceNo: string | null;
  bankName: string | null;
  chequeNo: string | null;
  chequeDate: string | null;
  chequeStatus: 'PENDING' | 'CLEARED' | 'BOUNCED' | null;
  notes: string | null;
  reversedAt: string | null;
  reversalReason: string | null;
  allocations: Array<{
    id: string;
    invoiceId: string;
    invoiceNumber: string | null;
    allocatedPaisa: string;
    reversedAt: string | null;
  }>;
}

export async function listPayments(
  ctx: { tenantId: string; userId: string },
  filters: {
    search?: string;
    ledgerType?: string;
    method?: string;
    dateFrom?: string;
    dateTo?: string;
  } = {},
): Promise<{
  rows: PaymentListRowDto[];
  summary: {
    collectedPaisa: string;
    unallocatedAdvancesPaisa: string;
    securityDepositsPaisa: string;
    refundsPaisa: string;
    reversedCount: number;
  };
}> {
  return withTenantTx(ctx, async (tx) => {
    const conditions = [eq(payments.tenantId, ctx.tenantId)];
    if (filters.dateFrom) conditions.push(gte(payments.paymentDateAd, filters.dateFrom));
    if (filters.dateTo) conditions.push(lte(payments.paymentDateAd, filters.dateTo));
    if (
      filters.ledgerType === 'RECEIVABLE_PAYMENT' ||
      filters.ledgerType === 'CUSTOMER_ADVANCE' ||
      filters.ledgerType === 'SECURITY_DEPOSIT' ||
      filters.ledgerType === 'REFUND'
    ) {
      conditions.push(eq(payments.ledgerType, filters.ledgerType));
    }
    if (
      filters.method === 'CASH' ||
      filters.method === 'BANK_TRANSFER' ||
      filters.method === 'FONEPAY_QR' ||
      filters.method === 'ESEWA' ||
      filters.method === 'KHALTI' ||
      filters.method === 'CARD' ||
      filters.method === 'CHEQUE' ||
      filters.method === 'OTHER'
    ) {
      conditions.push(eq(payments.method, filters.method));
    }
    if (filters.search?.trim()) {
      const pattern = `%${filters.search.trim()}%`;
      conditions.push(
        or(
          ilike(payments.receiptNumber, pattern),
          ilike(customers.name, pattern),
          ilike(payments.referenceNo, pattern),
          ilike(payments.chequeNo, pattern),
        )!,
      );
    }

    const payRows = await tx
      .select({
        p: payments,
        customerName: customers.name,
      })
      .from(payments)
      .innerJoin(customers, eq(customers.id, payments.customerId))
      .where(and(...conditions))
      .orderBy(desc(payments.paymentDateAd), desc(payments.createdAt));

    const allocRows = await tx
      .select({
        id: paymentAllocations.id,
        paymentId: paymentAllocations.paymentId,
        invoiceId: paymentAllocations.invoiceId,
        allocatedPaisa: paymentAllocations.allocatedPaisa,
        reversedAt: paymentAllocations.reversedAt,
        invoiceNumber: invoices.invoiceNumber,
      })
      .from(paymentAllocations)
      .innerJoin(invoices, eq(invoices.id, paymentAllocations.invoiceId))
      .where(eq(paymentAllocations.tenantId, ctx.tenantId));

    const allocsByPay = new Map<string, typeof allocRows>();
    for (const a of allocRows) {
      const list = allocsByPay.get(a.paymentId) ?? [];
      list.push(a);
      allocsByPay.set(a.paymentId, list);
    }

    let collected = 0n;
    let unallocatedAdvances = 0n;
    let securityDeposits = 0n;
    let refunds = 0n;
    let reversedCount = 0;

    const rows: PaymentListRowDto[] = payRows.map(({ p, customerName }) => {
      const list = allocsByPay.get(p.id) ?? [];
      const activeAlloc = list
        .filter((a) => !a.reversedAt)
        .reduce((s, a) => s + a.allocatedPaisa, 0n);
      const canAllocate =
        !p.reversedAt &&
        p.chequeStatus !== 'BOUNCED' &&
        (p.ledgerType === 'RECEIVABLE_PAYMENT' || p.ledgerType === 'CUSTOMER_ADVANCE');
      const unalloc = canAllocate && p.amountPaisa > activeAlloc ? p.amountPaisa - activeAlloc : 0n;

      if (p.reversedAt) {
        reversedCount += 1;
      } else if (p.chequeStatus !== 'BOUNCED') {
        if (p.ledgerType === 'SECURITY_DEPOSIT') {
          securityDeposits += p.amountPaisa;
        } else if (p.ledgerType === 'REFUND') {
          refunds += p.amountPaisa;
        } else {
          collected += p.amountPaisa;
          if (p.ledgerType === 'CUSTOMER_ADVANCE') unallocatedAdvances += unalloc;
        }
      }

      return {
        id: p.id,
        receiptNumber: p.receiptNumber,
        customerId: p.customerId,
        customerName,
        ledgerType: p.ledgerType,
        method: p.method,
        otherMethodLabel: p.otherMethodLabel,
        amountPaisa: p.amountPaisa.toString(),
        allocatedPaisa: activeAlloc.toString(),
        unallocatedPaisa: unalloc.toString(),
        taxAlreadyAccounted: p.taxAlreadyAccounted,
        taxBasePaisa: p.taxBasePaisa.toString(),
        taxVatPaisa: p.taxVatPaisa.toString(),
        paymentDateBs: p.paymentDateBs,
        paymentDateAd: p.paymentDateAd,
        referenceNo: p.referenceNo,
        bankName: p.bankName,
        chequeNo: p.chequeNo,
        chequeDate: p.chequeDate,
        chequeStatus: p.chequeStatus,
        notes: p.notes,
        reversedAt: p.reversedAt ? p.reversedAt.toISOString() : null,
        reversalReason: p.reversalReason,
        allocations: list.map((a) => ({
          id: a.id,
          invoiceId: a.invoiceId,
          invoiceNumber: a.invoiceNumber,
          allocatedPaisa: a.allocatedPaisa.toString(),
          reversedAt: a.reversedAt ? a.reversedAt.toISOString() : null,
        })),
      };
    });

    return {
      rows,
      summary: {
        collectedPaisa: collected.toString(),
        unallocatedAdvancesPaisa: unallocatedAdvances.toString(),
        securityDepositsPaisa: securityDeposits.toString(),
        refundsPaisa: refunds.toString(),
        reversedCount,
      },
    };
  });
}

export async function listUnallocatedCustomerCredits(
  ctx: { tenantId: string; userId: string },
  customerId: string,
) {
  return withTenantTx(ctx, async (tx) => {
    const payRows = await tx
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.tenantId, ctx.tenantId),
          eq(payments.customerId, customerId),
          isNull(payments.reversedAt),
        ),
      )
      .orderBy(desc(payments.paymentDateAd));

    const allocRows = await tx
      .select()
      .from(paymentAllocations)
      .where(and(eq(paymentAllocations.tenantId, ctx.tenantId), isNull(paymentAllocations.reversedAt)));

    const usedMap = new Map<string, bigint>();
    for (const a of allocRows) {
      usedMap.set(a.paymentId, (usedMap.get(a.paymentId) ?? 0n) + a.allocatedPaisa);
    }

    return payRows
      .filter(
        (p) =>
          p.chequeStatus !== 'BOUNCED' &&
          (p.ledgerType === 'CUSTOMER_ADVANCE' || p.ledgerType === 'RECEIVABLE_PAYMENT'),
      )
      .map((p) => {
        const used = usedMap.get(p.id) ?? 0n;
        const available = p.amountPaisa > used ? p.amountPaisa - used : 0n;
        return {
          id: p.id,
          receiptNumber: p.receiptNumber,
          ledgerType: p.ledgerType,
          method: p.method,
          paymentDateBs: p.paymentDateBs,
          paymentDateAd: p.paymentDateAd,
          amountPaisa: p.amountPaisa.toString(),
          availablePaisa: available.toString(),
          taxAlreadyAccounted: p.taxAlreadyAccounted,
          taxBasePaisa: p.taxBasePaisa.toString(),
          taxVatPaisa: p.taxVatPaisa.toString(),
        };
      })
      .filter((c) => BigInt(c.availablePaisa) > 0n);
  });
}

export async function recordPayment(
  ctx: { tenantId: string; userId: string },
  input: {
    customerId: string;
    branchId: string;
    ledgerType: PaymentLedgerType;
    method: PaymentMethod;
    otherMethodLabel?: string | null;
    amountPaisa: bigint;
    paymentDateAd: string;
    referenceNo?: string | null;
    bankName?: string | null;
    chequeNo?: string | null;
    chequeDate?: string | null;
    taxAlreadyAccounted?: boolean;
    taxBasePaisa?: bigint;
    taxVatPaisa?: bigint;
    notes?: string | null;
    idempotencyKey?: string | null;
    allocations?: Array<{ invoiceId: string; amountPaisa: bigint }>;
    ipAddress?: string | null;
  },
) {
  if (input.amountPaisa <= 0n) throw new Error('Payment amount must be greater than zero');

  return withTenantTx(ctx, async (tx, client) => {
    const idemKey = input.idempotencyKey?.trim();
    if (idemKey) {
      const [prev] = await tx
        .select()
        .from(idempotencyKeys)
        .where(and(eq(idempotencyKeys.tenantId, ctx.tenantId), eq(idempotencyKeys.key, idemKey)))
        .limit(1);
      if (prev?.responseBody) {
        return { ...(prev.responseBody as { id: string; receiptNumber: string }), replayed: true };
      }
    }

    const fyCode = getFiscalYearForInstant(new Date(`${input.paymentDateAd}T06:00:00Z`));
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
    if (!fyRow) throw new Error('No active fiscal year found');

    const [customer] = await tx
      .select({ id: customers.id, name: customers.name })
      .from(customers)
      .where(and(eq(customers.id, input.customerId), eq(customers.tenantId, ctx.tenantId)))
      .limit(1);
    if (!customer) throw new Error('Customer not found');

    const seriesMap: Record<PaymentLedgerType, string> = {
      RECEIVABLE_PAYMENT: 'RCT',
      CUSTOMER_ADVANCE: 'ADV',
      SECURITY_DEPOSIT: 'DEP',
      REFUND: 'REF',
    };
    const seriesCode = seriesMap[input.ledgerType];
    const seq = await allocateSequenceNumber(client, {
      tenantId: ctx.tenantId,
      fiscalYearId: fyRow.id,
      seriesCode,
      prefix: `${seriesCode}-${fyRow.code}-`,
      padding: 6,
    });

    const bsIso = formatBsIso(adToBs(input.paymentDateAd));
    const chequeStatus = input.method === 'CHEQUE' ? 'PENDING' : null;

    const [pay] = await tx
      .insert(payments)
      .values({
        tenantId: ctx.tenantId,
        branchId: input.branchId,
        fiscalYearId: fyRow.id,
        customerId: customer.id,
        receiptNumber: seq.formattedNumber,
        ledgerType: input.ledgerType,
        method: input.method,
        otherMethodLabel: input.method === 'OTHER' ? input.otherMethodLabel?.trim() || null : null,
        amountPaisa: input.amountPaisa,
        taxAlreadyAccounted: Boolean(input.taxAlreadyAccounted),
        taxBasePaisa: input.taxAlreadyAccounted ? (input.taxBasePaisa ?? 0n) : 0n,
        taxVatPaisa: input.taxAlreadyAccounted ? (input.taxVatPaisa ?? 0n) : 0n,
        paymentDateBs: bsIso,
        paymentDateAd: input.paymentDateAd,
        referenceNo: input.referenceNo?.trim() || seq.formattedNumber,
        bankName: input.bankName?.trim() || null,
        chequeNo: input.chequeNo?.trim() || null,
        chequeDate: input.chequeDate || null,
        chequeStatus,
        idempotencyKey: idemKey || null,
        notes: input.notes?.trim() || null,
        recordedBy: ctx.userId,
      })
      .returning();

    if (!pay) throw new Error('Failed to record payment');

    if (input.allocations?.length) {
      if (input.ledgerType === 'SECURITY_DEPOSIT' || input.ledgerType === 'REFUND') {
        throw new Error(`${input.ledgerType} cannot be allocated directly to invoices.`);
      }
      await applyAllocationsTx(tx, ctx, pay.id, input.allocations);
    }

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'PAYMENT_RECORDED',
      entityType: 'payment',
      entityId: pay.id,
      metadata: {
        receiptNumber: pay.receiptNumber,
        ledgerType: pay.ledgerType,
        method: pay.method,
        amountPaisa: pay.amountPaisa.toString(),
      },
      ipAddress: input.ipAddress,
    });

    const out = { id: pay.id, receiptNumber: pay.receiptNumber };
    if (idemKey) {
      await tx.insert(idempotencyKeys).values({
        tenantId: ctx.tenantId,
        key: idemKey,
        endpoint: '/api/payments',
        requestHash: sha256Hex(`${customer.id}:${pay.amountPaisa}:${input.paymentDateAd}`),
        statusCode: 201,
        responseBody: out,
        expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
      });
    }
    return out;
  });
}

async function applyAllocationsTx(
  tx: Parameters<Parameters<typeof withTenantTx>[1]>[0],
  ctx: { tenantId: string; userId: string },
  paymentId: string,
  allocations: Array<{ invoiceId: string; amountPaisa: bigint }>,
) {
  for (const a of allocations) {
    if (a.amountPaisa <= 0n) continue;
    const [inv] = await tx
      .select({ id: invoices.id, status: invoices.status, grandTotalPaisa: invoices.grandTotalPaisa })
      .from(invoices)
      .where(and(eq(invoices.id, a.invoiceId), eq(invoices.tenantId, ctx.tenantId)))
      .limit(1);
    if (!inv || inv.status !== 'ISSUED') {
      throw new Error('Allocations can only be applied to issued invoices.');
    }

    const existingAllocs = await tx
      .select({ allocatedPaisa: paymentAllocations.allocatedPaisa })
      .from(paymentAllocations)
      .where(
        and(
          eq(paymentAllocations.tenantId, ctx.tenantId),
          eq(paymentAllocations.invoiceId, inv.id),
          isNull(paymentAllocations.reversedAt),
        ),
      );
    const cns = await tx
      .select({ grandTotalPaisa: creditNotes.grandTotalPaisa })
      .from(creditNotes)
      .where(
        and(
          eq(creditNotes.tenantId, ctx.tenantId),
          eq(creditNotes.originalInvoiceId, inv.id),
          eq(creditNotes.status, 'ISSUED'),
        ),
      );
    const dns = await tx
      .select({ grandTotalPaisa: debitNotes.grandTotalPaisa })
      .from(debitNotes)
      .where(
        and(
          eq(debitNotes.tenantId, ctx.tenantId),
          eq(debitNotes.originalInvoiceId, inv.id),
          eq(debitNotes.status, 'ISSUED'),
        ),
      );

    const paid = existingAllocs.reduce((s, r) => s + r.allocatedPaisa, 0n);
    const cnTotal = cns.reduce((s, r) => s + r.grandTotalPaisa, 0n);
    const dnTotal = dns.reduce((s, r) => s + r.grandTotalPaisa, 0n);
    const remaining = inv.grandTotalPaisa + dnTotal - cnTotal - paid;

    if (a.amountPaisa > remaining) {
      throw new Error('Allocation exceeds the invoice remaining balance.');
    }

    await tx.insert(paymentAllocations).values({
      tenantId: ctx.tenantId,
      paymentId,
      invoiceId: inv.id,
      allocatedPaisa: a.amountPaisa,
      allocatedBy: ctx.userId,
    });
  }
}

export async function allocatePaymentToInvoices(
  ctx: { tenantId: string; userId: string },
  paymentId: string,
  allocations: Array<{ invoiceId: string; amountPaisa: bigint }>,
  ipAddress?: string | null,
) {
  return withTenantTx(ctx, async (tx) => {
    await applyAllocationsTx(tx, ctx, paymentId, allocations);
    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'PAYMENT_ALLOCATED',
      entityType: 'payment',
      entityId: paymentId,
      metadata: {
        allocations: allocations.map((a) => ({
          invoiceId: a.invoiceId,
          amountPaisa: a.amountPaisa.toString(),
        })),
      },
      ipAddress,
    });
    return { ok: true };
  });
}

export async function reversePayment(
  ctx: { tenantId: string; userId: string },
  paymentId: string,
  reason: string,
  ipAddress?: string | null,
) {
  if (!reason.trim()) throw new Error('Reversal reason is mandatory');
  return withTenantTx(ctx, async (tx) => {
    const [existing] = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.id, paymentId), eq(payments.tenantId, ctx.tenantId)))
      .limit(1);
    if (!existing) return { ok: false, error: 'NOT_FOUND' as const };
    if (existing.reversedAt) return { ok: false, error: 'ALREADY_REVERSED' as const };

    const now = new Date();
    await tx
      .update(payments)
      .set({ reversedAt: now, reversalReason: reason.trim(), reversedBy: ctx.userId })
      .where(and(eq(payments.id, paymentId), eq(payments.tenantId, ctx.tenantId)));

    await tx
      .update(paymentAllocations)
      .set({ reversedAt: now, reversalReason: `Payment reversed: ${reason.trim()}` })
      .where(
        and(
          eq(paymentAllocations.paymentId, paymentId),
          eq(paymentAllocations.tenantId, ctx.tenantId),
          isNull(paymentAllocations.reversedAt),
        ),
      );

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'PAYMENT_REVERSED',
      entityType: 'payment',
      entityId: paymentId,
      metadata: { receiptNumber: existing.receiptNumber, reason: reason.trim() },
      ipAddress,
    });

    return { ok: true as const };
  });
}

export async function updateChequeStatus(
  ctx: { tenantId: string; userId: string },
  paymentId: string,
  status: 'CLEARED' | 'BOUNCED',
  reason?: string,
  ipAddress?: string | null,
) {
  return withTenantTx(ctx, async (tx) => {
    const [existing] = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.id, paymentId), eq(payments.tenantId, ctx.tenantId)))
      .limit(1);
    if (!existing) return { ok: false, error: 'NOT_FOUND' as const };
    if (existing.method !== 'CHEQUE') return { ok: false, error: 'NOT_CHEQUE' as const };

    await tx
      .update(payments)
      .set({ chequeStatus: status })
      .where(and(eq(payments.id, paymentId), eq(payments.tenantId, ctx.tenantId)));

    if (status === 'BOUNCED') {
      await tx
        .update(paymentAllocations)
        .set({
          reversedAt: new Date(),
          reversalReason: reason?.trim() || 'Cheque bounced',
        })
        .where(
          and(
            eq(paymentAllocations.paymentId, paymentId),
            eq(paymentAllocations.tenantId, ctx.tenantId),
            isNull(paymentAllocations.reversedAt),
          ),
        );
    }

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: status === 'BOUNCED' ? 'CHEQUE_BOUNCED' : 'CHEQUE_CLEARED',
      entityType: 'payment',
      entityId: paymentId,
      metadata: { receiptNumber: existing.receiptNumber, chequeNo: existing.chequeNo, reason },
      ipAddress,
    });

    return { ok: true as const };
  });
}

export async function getPaymentDetailForPdf(
  ctx: { tenantId: string; userId: string },
  paymentId: string,
) {
  return withTenantTx(ctx, async (tx) => {
    const [pay] = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.id, paymentId), eq(payments.tenantId, ctx.tenantId)))
      .limit(1);
    if (!pay) return null;
    const [customer] = await tx
      .select()
      .from(customers)
      .where(and(eq(customers.id, pay.customerId), eq(customers.tenantId, ctx.tenantId)))
      .limit(1);
    const [tenant] = await tx
      .select()
      .from(tenants)
      .where(eq(tenants.id, ctx.tenantId))
      .limit(1);
    return { pay, customer, tenant };
  });
}
