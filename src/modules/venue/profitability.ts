import { and, desc, eq, gte, isNull, lte, ne } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import {
  creditNotes,
  debitNotes,
  expenses,
  invoices,
  paymentAllocations,
  payments,
  venueExpenseAllocations,
  venueHalls,
  venueReservations,
} from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';

export interface EventProfitabilityRowDto {
  reservationId: string;
  bookingCode: string;
  eventTitle: string;
  eventType: string;
  eventDateBs: string;
  eventDateAd: string;
  hallName: string;
  status: string;
  estimatedValuePaisa: string;
  recognizedRevenueExVatPaisa: string;
  issuedTotalIncVatPaisa: string;
  foodCostPaisa: string;
  decorationCostPaisa: string;
  staffingCostPaisa: string;
  otherDirectCostPaisa: string;
  totalDirectCostPaisa: string;
  contributionMarginPaisa: string;
  contributionMarginPct: string;
  outstandingBalancePaisa: string;
  isPreliminary: boolean;
}

export async function getEventProfitabilityReport(
  ctx: { tenantId: string; userId: string },
  filters: { dateFrom?: string; dateTo?: string; branchId?: string; hallId?: string; eventType?: string } = {},
) {
  return withTenantTx(ctx, async (tx) => {
    const conds = [
      eq(venueReservations.tenantId, ctx.tenantId),
      ne(venueReservations.status, 'MAINTENANCE_BLOCK'),
    ];
    if (filters.dateFrom) conds.push(gte(venueReservations.eventDateAd, filters.dateFrom));
    if (filters.dateTo) conds.push(lte(venueReservations.eventDateAd, filters.dateTo));
    if (filters.branchId) conds.push(eq(venueReservations.branchId, filters.branchId));
    if (filters.hallId) conds.push(eq(venueReservations.hallId, filters.hallId));
    if (filters.eventType) conds.push(eq(venueReservations.eventType, filters.eventType as never));

    const resRows = await tx
      .select({ r: venueReservations, hallName: venueHalls.name })
      .from(venueReservations)
      .innerJoin(venueHalls, eq(venueHalls.id, venueReservations.hallId))
      .where(and(...conds))
      .orderBy(desc(venueReservations.eventDateAd));

    const invRows = await tx
      .select()
      .from(invoices)
      .where(and(eq(invoices.tenantId, ctx.tenantId), eq(invoices.status, 'ISSUED')));
    const cnRows = await tx
      .select()
      .from(creditNotes)
      .where(and(eq(creditNotes.tenantId, ctx.tenantId), eq(creditNotes.status, 'ISSUED')));
    const dnRows = await tx
      .select()
      .from(debitNotes)
      .where(and(eq(debitNotes.tenantId, ctx.tenantId), eq(debitNotes.status, 'ISSUED')));
    const allocPayRows = await tx
      .select()
      .from(paymentAllocations)
      .where(and(eq(paymentAllocations.tenantId, ctx.tenantId), isNull(paymentAllocations.reversedAt)));
    const expRows = await tx
      .select()
      .from(expenses)
      .where(and(eq(expenses.tenantId, ctx.tenantId), ne(expenses.approvalStatus, 'REJECTED')));
    const splitRows = await tx
      .select()
      .from(venueExpenseAllocations)
      .where(eq(venueExpenseAllocations.tenantId, ctx.tenantId));
    const payRows = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.tenantId, ctx.tenantId), isNull(payments.reversedAt)));

    // Map invoices by reservation
    const invIdsByRes = new Map<string, Set<string>>();
    const revExVatByRes = new Map<string, bigint>();
    const invIncVatByRes = new Map<string, bigint>();
    const paidByInv = new Map<string, bigint>();
    for (const pa of allocPayRows) paidByInv.set(pa.invoiceId, (paidByInv.get(pa.invoiceId) ?? 0n) + pa.allocatedPaisa);

    const cnByInv = new Map<string, { exVat: bigint; gross: bigint }>();
    for (const c of cnRows) {
      const cur = cnByInv.get(c.originalInvoiceId) ?? { exVat: 0n, gross: 0n };
      cur.exVat += c.taxablePaisa + c.exemptPaisa;
      cur.gross += c.grandTotalPaisa;
      cnByInv.set(c.originalInvoiceId, cur);
    }
    const dnByInv = new Map<string, { exVat: bigint; gross: bigint }>();
    for (const d of dnRows) {
      const cur = dnByInv.get(d.originalInvoiceId) ?? { exVat: 0n, gross: 0n };
      cur.exVat += d.taxablePaisa + d.exemptPaisa;
      cur.gross += d.grandTotalPaisa;
      dnByInv.set(d.originalInvoiceId, cur);
    }

    const paidByRes = new Map<string, bigint>();
    for (const inv of invRows) {
      if (!inv.reservationId) continue;
      const set = invIdsByRes.get(inv.reservationId) ?? new Set<string>();
      set.add(inv.id);
      invIdsByRes.set(inv.reservationId, set);

      const cn = cnByInv.get(inv.id) ?? { exVat: 0n, gross: 0n };
      const dn = dnByInv.get(inv.id) ?? { exVat: 0n, gross: 0n };
      revExVatByRes.set(
        inv.reservationId,
        (revExVatByRes.get(inv.reservationId) ?? 0n) + inv.taxablePaisa + inv.exemptPaisa + dn.exVat - cn.exVat,
      );
      invIncVatByRes.set(
        inv.reservationId,
        (invIncVatByRes.get(inv.reservationId) ?? 0n) + inv.grandTotalPaisa + dn.gross - cn.gross,
      );
      paidByRes.set(inv.reservationId, (paidByRes.get(inv.reservationId) ?? 0n) + (paidByInv.get(inv.id) ?? 0n));
    }

    // Track which expenses have split allocations so they are never double-counted with expenses.reservationId
    const splitExpIds = new Set(splitRows.map((s) => s.expenseId));
    const costsByRes = new Map<string, { food: bigint; decor: bigint; staff: bigint; other: bigint }>();
    const addCost = (resId: string, bucket: 'FOOD' | 'DECORATION' | 'STAFFING' | 'OTHER', amt: bigint) => {
      const cur = costsByRes.get(resId) ?? { food: 0n, decor: 0n, staff: 0n, other: 0n };
      if (bucket === 'FOOD') cur.food += amt;
      else if (bucket === 'DECORATION') cur.decor += amt;
      else if (bucket === 'STAFFING') cur.staff += amt;
      else cur.other += amt;
      costsByRes.set(resId, cur);
    };

    for (const s of splitRows) {
      addCost(s.reservationId, s.costBucket, s.allocatedPaisa);
    }
    for (const e of expRows) {
      if (!e.reservationId || splitExpIds.has(e.id)) continue;
      const bucket =
        e.costCategory === 'FOOD'
          ? 'FOOD'
          : e.costCategory === 'DECORATION' || e.costCategory === 'FLOWERS'
            ? 'DECORATION'
            : e.costCategory === 'EVENT_STAFF' || e.costCategory === 'FREELANCE_WORKERS'
              ? 'STAFFING'
              : 'OTHER';
      addCost(e.reservationId, bucket, e.subtotalPaisa); // Exclude recoverable input VAT
    }

    // Keep refundable security deposits completely separate (never added to revenue)
    void payRows;

    let sumRev = 0n;
    let sumCost = 0n;
    let sumMargin = 0n;

    const rows: EventProfitabilityRowDto[] = resRows.map(({ r, hallName }) => {
      const revExVat = revExVatByRes.get(r.id) ?? 0n;
      const incVat = invIncVatByRes.get(r.id) ?? 0n;
      const paid = paidByRes.get(r.id) ?? 0n;
      const bal = incVat > paid ? incVat - paid : 0n;
      const c = costsByRes.get(r.id) ?? { food: 0n, decor: 0n, staff: 0n, other: 0n };
      const totCost = c.food + c.decor + c.staff + c.other;
      const margin = revExVat - totCost;
      const pct = revExVat > 0n ? ((Number(margin) / Number(revExVat)) * 100).toFixed(1) : '0.0';

      sumRev += revExVat;
      sumCost += totCost;
      sumMargin += margin;

      return {
        reservationId: r.id,
        bookingCode: r.bookingCode,
        eventTitle: r.eventTitle,
        eventType: r.eventType,
        eventDateBs: r.eventDateBs,
        eventDateAd: r.eventDateAd,
        hallName,
        status: r.status,
        estimatedValuePaisa: r.estimatedTotalPaisa.toString(),
        recognizedRevenueExVatPaisa: revExVat.toString(),
        issuedTotalIncVatPaisa: incVat.toString(),
        foodCostPaisa: c.food.toString(),
        decorationCostPaisa: c.decor.toString(),
        staffingCostPaisa: c.staff.toString(),
        otherDirectCostPaisa: c.other.toString(),
        totalDirectCostPaisa: totCost.toString(),
        contributionMarginPaisa: margin.toString(),
        contributionMarginPct: pct,
        outstandingBalancePaisa: bal.toString(),
        isPreliminary: totCost === 0n || r.settlementStatus !== 'SETTLED',
      };
    });

    return {
      rows,
      summary: {
        recognizedRevenueExVatPaisa: sumRev.toString(),
        totalDirectCostPaisa: sumCost.toString(),
        contributionMarginPaisa: sumMargin.toString(),
        contributionMarginPct: sumRev > 0n ? ((Number(sumMargin) / Number(sumRev)) * 100).toFixed(1) : '0.0',
      },
      labelNote:
        'Event Contribution Margin reflects recognized issued revenue (excluding output VAT & refundable deposits) minus direct event costs. It is NOT net business profit because indirect overhead is excluded.',
    };
  });
}

export async function allocateExpenseAcrossEvents(
  ctx: { tenantId: string; userId: string },
  expenseId: string,
  allocations: Array<{
    reservationId: string;
    allocatedPaisa: bigint;
    costBucket: 'FOOD' | 'DECORATION' | 'STAFFING' | 'OTHER';
    notes?: string;
  }>,
  ipAddress?: string | null,
) {
  return withTenantTx(ctx, async (tx) => {
    const [exp] = await tx
      .select()
      .from(expenses)
      .where(and(eq(expenses.id, expenseId), eq(expenses.tenantId, ctx.tenantId)))
      .limit(1);
    if (!exp) throw new Error('Expense not found');

    const totalRequested = allocations.reduce((s, a) => s + a.allocatedPaisa, 0n);
    if (totalRequested > exp.totalPaisa) {
      throw new Error('Split allocations exceed the total expense amount.');
    }

    await tx
      .delete(venueExpenseAllocations)
      .where(and(eq(venueExpenseAllocations.tenantId, ctx.tenantId), eq(venueExpenseAllocations.expenseId, expenseId)));

    for (const a of allocations) {
      if (a.allocatedPaisa <= 0n) continue;
      await tx.insert(venueExpenseAllocations).values({
        tenantId: ctx.tenantId,
        expenseId,
        reservationId: a.reservationId,
        allocatedPaisa: a.allocatedPaisa,
        costBucket: a.costBucket,
        notes: a.notes?.trim() || null,
        allocatedBy: ctx.userId,
      });
    }

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'VENUE_EXPENSE_ALLOCATED',
      entityType: 'expense',
      entityId: expenseId,
      metadata: { count: allocations.length, totalAllocatedPaisa: totalRequested.toString() },
      ipAddress,
    });
    return { ok: true };
  });
}
