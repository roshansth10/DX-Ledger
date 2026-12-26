import { and, desc, eq, isNull, lt, ne } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import { daybookSessions, expenses, payments, vendorPayments } from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';
import { adToBs, formatBsIso } from '@/lib/nepali-date';

export interface DaybookLiveSummary {
  branchId: string;
  registerCode: string;
  businessDateAd: string;
  businessDateBs: string;
  openingCashPaisa: string;
  cashSalesPaisa: string;
  cashAdvancesPaisa: string;
  otherCashInPaisa: string;
  cashExpensesPaisa: string;
  cashRefundsPaisa: string;
  vendorCashPaisa: string;
  expectedClosingPaisa: string;
  nonCashBreakdown: Array<{ method: string; inflowPaisa: string; outflowPaisa: string }>;
  existingSession: {
    id: string;
    status: 'OPEN' | 'CLOSED' | 'APPROVED';
    actualClosingPaisa: string | null;
    variancePaisa: string | null;
    closedAt: string | null;
    approvedAt: string | null;
    notes: string | null;
  } | null;
}

async function computeDaybookTotals(
  tx: Parameters<Parameters<typeof withTenantTx>[1]>[0],
  params: { tenantId: string; branchId: string; registerCode: string; businessDateAd: string },
) {
  const [existing] = await tx
    .select()
    .from(daybookSessions)
    .where(
      and(
        eq(daybookSessions.tenantId, params.tenantId),
        eq(daybookSessions.branchId, params.branchId),
        eq(daybookSessions.registerCode, params.registerCode),
        eq(daybookSessions.businessDateAd, params.businessDateAd),
      ),
    )
    .limit(1);

  let openingCash = 0n;
  if (existing) {
    openingCash = existing.openingCashPaisa;
  } else {
    const [prior] = await tx
      .select({ actualClosingPaisa: daybookSessions.actualClosingPaisa })
      .from(daybookSessions)
      .where(
        and(
          eq(daybookSessions.tenantId, params.tenantId),
          eq(daybookSessions.branchId, params.branchId),
          eq(daybookSessions.registerCode, params.registerCode),
          lt(daybookSessions.businessDateAd, params.businessDateAd),
        ),
      )
      .orderBy(desc(daybookSessions.businessDateAd))
      .limit(1);
    if (prior?.actualClosingPaisa !== null && prior?.actualClosingPaisa !== undefined) {
      openingCash = prior.actualClosingPaisa;
    }
  }

  const payRows = await tx
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.tenantId, params.tenantId),
        eq(payments.branchId, params.branchId),
        eq(payments.paymentDateAd, params.businessDateAd),
        isNull(payments.reversedAt),
      ),
    );

  const expRows = await tx
    .select()
    .from(expenses)
    .where(
      and(
        eq(expenses.tenantId, params.tenantId),
        eq(expenses.branchId, params.branchId),
        eq(expenses.expenseDateAd, params.businessDateAd),
        eq(expenses.paymentStatus, 'PAID'),
        ne(expenses.approvalStatus, 'REJECTED'),
      ),
    );

  const vpRows = await tx
    .select()
    .from(vendorPayments)
    .where(
      and(
        eq(vendorPayments.tenantId, params.tenantId),
        eq(vendorPayments.branchId, params.branchId),
        eq(vendorPayments.paymentDateAd, params.businessDateAd),
        isNull(vendorPayments.reversedAt),
      ),
    );

  let cashSales = 0n;
  let cashAdvances = 0n;
  let otherCashIn = 0n;
  let cashRefunds = 0n;
  const nonCash = new Map<string, { in: bigint; out: bigint }>();

  for (const p of payRows) {
    if (p.chequeStatus === 'BOUNCED') continue;
    if (p.method === 'CASH') {
      if (p.ledgerType === 'RECEIVABLE_PAYMENT') cashSales += p.amountPaisa;
      else if (p.ledgerType === 'CUSTOMER_ADVANCE') cashAdvances += p.amountPaisa;
      else if (p.ledgerType === 'SECURITY_DEPOSIT') otherCashIn += p.amountPaisa;
      else if (p.ledgerType === 'REFUND') cashRefunds += p.amountPaisa;
    } else {
      const cur = nonCash.get(p.method) ?? { in: 0n, out: 0n };
      if (p.ledgerType === 'REFUND') cur.out += p.amountPaisa;
      else cur.in += p.amountPaisa;
      nonCash.set(p.method, cur);
    }
  }

  let cashExpenses = 0n;
  for (const e of expRows) {
    const m = (e.paymentMethod || 'CASH').toUpperCase();
    if (m === 'CASH') {
      cashExpenses += e.totalPaisa;
    } else {
      const cur = nonCash.get(m) ?? { in: 0n, out: 0n };
      cur.out += e.totalPaisa;
      nonCash.set(m, cur);
    }
  }

  let vendorCash = 0n;
  for (const vp of vpRows) {
    if (vp.method === 'CASH') {
      vendorCash += vp.amountPaisa;
    } else {
      const cur = nonCash.get(vp.method) ?? { in: 0n, out: 0n };
      cur.out += vp.amountPaisa;
      nonCash.set(vp.method, cur);
    }
  }

  const expectedClosing =
    openingCash + cashSales + cashAdvances + otherCashIn - cashExpenses - cashRefunds - vendorCash;

  return {
    existing: existing ?? null,
    openingCash,
    cashSales,
    cashAdvances,
    otherCashIn,
    cashExpenses,
    cashRefunds,
    vendorCash,
    expectedClosing,
    nonCashBreakdown: Array.from(nonCash.entries()).map(([method, v]) => ({
      method,
      inflowPaisa: v.in.toString(),
      outflowPaisa: v.out.toString(),
    })),
  };
}

export async function getDaybookForDate(
  ctx: { tenantId: string; userId: string },
  params: { branchId: string; businessDateAd: string; registerCode?: string },
): Promise<DaybookLiveSummary> {
  const registerCode = (params.registerCode || 'MAIN').trim().toUpperCase();
  return withTenantTx(ctx, async (tx) => {
    const c = await computeDaybookTotals(tx, {
      tenantId: ctx.tenantId,
      branchId: params.branchId,
      registerCode,
      businessDateAd: params.businessDateAd,
    });
    return {
      branchId: params.branchId,
      registerCode,
      businessDateAd: params.businessDateAd,
      businessDateBs: formatBsIso(adToBs(params.businessDateAd)),
      openingCashPaisa: c.openingCash.toString(),
      cashSalesPaisa: c.cashSales.toString(),
      cashAdvancesPaisa: c.cashAdvances.toString(),
      otherCashInPaisa: c.otherCashIn.toString(),
      cashExpensesPaisa: c.cashExpenses.toString(),
      cashRefundsPaisa: c.cashRefunds.toString(),
      vendorCashPaisa: c.vendorCash.toString(),
      expectedClosingPaisa: c.expectedClosing.toString(),
      nonCashBreakdown: c.nonCashBreakdown,
      existingSession: c.existing
        ? {
            id: c.existing.id,
            status: c.existing.status,
            actualClosingPaisa: c.existing.actualClosingPaisa?.toString() ?? null,
            variancePaisa: c.existing.variancePaisa?.toString() ?? null,
            closedAt: c.existing.closedAt?.toISOString() ?? null,
            approvedAt: c.existing.approvedAt?.toISOString() ?? null,
            notes: c.existing.notes,
          }
        : null,
    };
  });
}

export async function listDaybookSessions(
  ctx: { tenantId: string; userId: string },
  branchId?: string,
) {
  return withTenantTx(ctx, async (tx) => {
    const conds = [eq(daybookSessions.tenantId, ctx.tenantId)];
    if (branchId) conds.push(eq(daybookSessions.branchId, branchId));

    const rows = await tx
      .select()
      .from(daybookSessions)
      .where(and(...conds))
      .orderBy(desc(daybookSessions.businessDateAd));

    return rows.map((s) => ({
      id: s.id,
      branchId: s.branchId,
      registerCode: s.registerCode,
      businessDateBs: s.businessDateBs,
      businessDateAd: s.businessDateAd,
      openingCashPaisa: s.openingCashPaisa.toString(),
      expectedClosingPaisa: s.expectedClosingPaisa.toString(),
      actualClosingPaisa: s.actualClosingPaisa?.toString() ?? null,
      variancePaisa: s.variancePaisa?.toString() ?? null,
      status: s.status,
      closedAt: s.closedAt?.toISOString() ?? null,
      approvedAt: s.approvedAt?.toISOString() ?? null,
      notes: s.notes,
    }));
  });
}

export async function closeDaybookSession(
  ctx: { tenantId: string; userId: string },
  input: {
    branchId: string;
    registerCode?: string;
    businessDateAd: string;
    openingCashPaisaOverride?: bigint;
    actualClosingPaisa: bigint;
    notes?: string | null;
  },
  ipAddress?: string | null,
): Promise<
  | { ok: true; id: string; expectedClosingPaisa: string; variancePaisa: string }
  | { ok: false; code: 'ALREADY_CLOSED'; message: string }
> {
  const registerCode = (input.registerCode || 'MAIN').trim().toUpperCase();
  return withTenantTx(ctx, async (tx) => {
    const c = await computeDaybookTotals(tx, {
      tenantId: ctx.tenantId,
      branchId: input.branchId,
      registerCode,
      businessDateAd: input.businessDateAd,
    });

    if (c.existing && (c.existing.status === 'CLOSED' || c.existing.status === 'APPROVED')) {
      return {
        ok: false,
        code: 'ALREADY_CLOSED',
        message: `Daybook for ${input.businessDateAd} (${registerCode}) is already ${c.existing.status}.`,
      };
    }

    const opening = input.openingCashPaisaOverride ?? c.openingCash;
    const expected =
      opening +
      c.cashSales +
      c.cashAdvances +
      c.otherCashIn -
      c.cashExpenses -
      c.cashRefunds -
      c.vendorCash;
    const variance = input.actualClosingPaisa - expected;
    const bsIso = formatBsIso(adToBs(input.businessDateAd));

    let sessionId: string;
    if (c.existing) {
      const [updated] = await tx
        .update(daybookSessions)
        .set({
          openingCashPaisa: opening,
          cashSalesPaisa: c.cashSales,
          cashAdvancesPaisa: c.cashAdvances,
          otherCashInPaisa: c.otherCashIn,
          cashExpensesPaisa: c.cashExpenses,
          cashRefundsPaisa: c.cashRefunds,
          vendorCashPaisa: c.vendorCash,
          expectedClosingPaisa: expected,
          actualClosingPaisa: input.actualClosingPaisa,
          variancePaisa: variance,
          status: 'CLOSED',
          closedBy: ctx.userId,
          closedAt: new Date(),
          notes: input.notes?.trim() || null,
        })
        .where(and(eq(daybookSessions.id, c.existing.id), eq(daybookSessions.tenantId, ctx.tenantId)))
        .returning({ id: daybookSessions.id });
      sessionId = updated!.id;
    } else {
      const [created] = await tx
        .insert(daybookSessions)
        .values({
          tenantId: ctx.tenantId,
          branchId: input.branchId,
          registerCode,
          businessDateBs: bsIso,
          businessDateAd: input.businessDateAd,
          openingCashPaisa: opening,
          cashSalesPaisa: c.cashSales,
          cashAdvancesPaisa: c.cashAdvances,
          otherCashInPaisa: c.otherCashIn,
          cashExpensesPaisa: c.cashExpenses,
          cashRefundsPaisa: c.cashRefunds,
          vendorCashPaisa: c.vendorCash,
          expectedClosingPaisa: expected,
          actualClosingPaisa: input.actualClosingPaisa,
          variancePaisa: variance,
          status: 'CLOSED',
          closedBy: ctx.userId,
          closedAt: new Date(),
          notes: input.notes?.trim() || null,
        })
        .returning({ id: daybookSessions.id });
      sessionId = created!.id;
    }

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'DAYBOOK_CLOSED',
      entityType: 'daybook_session',
      entityId: sessionId,
      metadata: {
        businessDateAd: input.businessDateAd,
        registerCode,
        expectedClosingPaisa: expected.toString(),
        actualClosingPaisa: input.actualClosingPaisa.toString(),
        variancePaisa: variance.toString(),
      },
      ipAddress,
    });

    return {
      ok: true,
      id: sessionId,
      expectedClosingPaisa: expected.toString(),
      variancePaisa: variance.toString(),
    };
  });
}

export async function approveDaybookSession(
  ctx: { tenantId: string; userId: string },
  sessionId: string,
  ipAddress?: string | null,
) {
  return withTenantTx(ctx, async (tx) => {
    const [existing] = await tx
      .select()
      .from(daybookSessions)
      .where(and(eq(daybookSessions.id, sessionId), eq(daybookSessions.tenantId, ctx.tenantId)))
      .limit(1);
    if (!existing) return { ok: false, error: 'NOT_FOUND' as const };
    if (existing.status === 'APPROVED') return { ok: false, error: 'ALREADY_APPROVED' as const };

    await tx
      .update(daybookSessions)
      .set({ status: 'APPROVED', approvedBy: ctx.userId, approvedAt: new Date() })
      .where(and(eq(daybookSessions.id, sessionId), eq(daybookSessions.tenantId, ctx.tenantId)));

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'DAYBOOK_APPROVED',
      entityType: 'daybook_session',
      entityId: sessionId,
      metadata: { businessDateAd: existing.businessDateAd, variancePaisa: existing.variancePaisa?.toString() },
      ipAddress,
    });
    return { ok: true as const };
  });
}
