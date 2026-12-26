import { and, desc, eq, gte, ilike, lte, or } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import { expenseCategories, expenses, fiscalYears, vendors } from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';
import { adToBs, formatBsIso, getFiscalYearForInstant } from '@/lib/nepali-date';

export type CostCategory =
  | 'FOOD'
  | 'FLOWERS'
  | 'DECORATION'
  | 'GAS_FUEL'
  | 'FREELANCE_WORKERS'
  | 'EVENT_STAFF'
  | 'SOUND_LIGHTING'
  | 'UTILITIES'
  | 'OVERHEAD'
  | 'OTHER';

export async function listExpenseCategories(ctx: { tenantId: string; userId: string }) {
  return withTenantTx(ctx, async (tx) => {
    return tx
      .select()
      .from(expenseCategories)
      .where(and(eq(expenseCategories.tenantId, ctx.tenantId), eq(expenseCategories.isActive, true)))
      .orderBy(expenseCategories.name);
  });
}

export async function listExpenses(
  ctx: { tenantId: string; userId: string },
  filters: {
    search?: string;
    categoryId?: string;
    costCategory?: string;
    paymentStatus?: string;
    approvalStatus?: string;
    dateFrom?: string;
    dateTo?: string;
  } = {},
) {
  return withTenantTx(ctx, async (tx) => {
    const conds = [eq(expenses.tenantId, ctx.tenantId)];
    if (filters.categoryId) conds.push(eq(expenses.categoryId, filters.categoryId));
    if (filters.dateFrom) conds.push(gte(expenses.expenseDateAd, filters.dateFrom));
    if (filters.dateTo) conds.push(lte(expenses.expenseDateAd, filters.dateTo));
    if (
      filters.paymentStatus === 'UNPAID' ||
      filters.paymentStatus === 'PARTIAL' ||
      filters.paymentStatus === 'PAID'
    ) {
      conds.push(eq(expenses.paymentStatus, filters.paymentStatus));
    }
    if (
      filters.approvalStatus === 'DRAFT' ||
      filters.approvalStatus === 'PENDING' ||
      filters.approvalStatus === 'APPROVED' ||
      filters.approvalStatus === 'REJECTED'
    ) {
      conds.push(eq(expenses.approvalStatus, filters.approvalStatus));
    }
    if (filters.search?.trim()) {
      const p = `%${filters.search.trim()}%`;
      conds.push(
        or(
          ilike(expenses.vendorName, p),
          ilike(expenses.billNumber, p),
          ilike(expenses.notes, p),
        )!,
      );
    }

    const rows = await tx
      .select({
        e: expenses,
        categoryName: expenseCategories.name,
        linkedVendorName: vendors.name,
      })
      .from(expenses)
      .leftJoin(expenseCategories, eq(expenseCategories.id, expenses.categoryId))
      .leftJoin(vendors, eq(vendors.id, expenses.vendorId))
      .where(and(...conds))
      .orderBy(desc(expenses.expenseDateAd), desc(expenses.createdAt));

    let totalApproved = 0n;
    let totalUnpaid = 0n;
    let pendingCount = 0;

    const mapped = rows.map(({ e, categoryName, linkedVendorName }) => {
      if (e.approvalStatus === 'APPROVED') totalApproved += e.totalPaisa;
      if (e.approvalStatus === 'PENDING') pendingCount += 1;
      if (e.approvalStatus !== 'REJECTED' && e.paymentStatus !== 'PAID') {
        totalUnpaid += e.totalPaisa;
      }
      return {
        id: e.id,
        categoryId: e.categoryId,
        categoryName: categoryName ?? e.costCategory,
        costCategory: e.costCategory,
        vendorId: e.vendorId,
        vendorName: linkedVendorName ?? e.vendorName ?? '—',
        billNumber: e.billNumber,
        expenseDateBs: e.expenseDateBs,
        expenseDateAd: e.expenseDateAd,
        dueDateAd: e.dueDateAd,
        subtotalPaisa: e.subtotalPaisa.toString(),
        vatPaisa: e.vatPaisa.toString(),
        totalPaisa: e.totalPaisa.toString(),
        paymentMethod: e.paymentMethod,
        paymentStatus: e.paymentStatus,
        approvalStatus: e.approvalStatus,
        isDirectEventCost: e.isDirectEventCost,
        reservationId: e.reservationId,
        attachmentPath: e.attachmentPath,
        notes: e.notes,
      };
    });

    return {
      rows: mapped,
      summary: {
        totalApprovedPaisa: totalApproved.toString(),
        totalUnpaidPaisa: totalUnpaid.toString(),
        pendingCount,
      },
    };
  });
}

export async function createExpense(
  ctx: { tenantId: string; userId: string },
  input: {
    branchId: string;
    categoryId?: string | null;
    costCategory: CostCategory;
    vendorId?: string | null;
    vendorName?: string | null;
    billNumber?: string | null;
    expenseDateAd: string;
    dueDateAd?: string | null;
    subtotalPaisa: bigint;
    vatPaisa?: bigint;
    paymentMethod?: string | null;
    paymentStatus: 'UNPAID' | 'PARTIAL' | 'PAID';
    approvalStatus?: 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED';
    isDirectEventCost?: boolean;
    reservationId?: string | null;
    attachmentPath?: string | null;
    notes?: string | null;
  },
  ipAddress?: string | null,
) {
  if (input.subtotalPaisa <= 0n) throw new Error('Expense amount must be greater than zero');
  const vat = input.vatPaisa ?? 0n;
  const total = input.subtotalPaisa + vat;

  return withTenantTx(ctx, async (tx) => {
    const fyCode = getFiscalYearForInstant(new Date(`${input.expenseDateAd}T06:00:00Z`));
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

    let resolvedVendorName = input.vendorName?.trim() || null;
    if (input.vendorId) {
      const [v] = await tx
        .select({ name: vendors.name })
        .from(vendors)
        .where(and(eq(vendors.id, input.vendorId), eq(vendors.tenantId, ctx.tenantId)))
        .limit(1);
      if (v) resolvedVendorName = v.name;
    }

    const bsIso = formatBsIso(adToBs(input.expenseDateAd));
    const [created] = await tx
      .insert(expenses)
      .values({
        tenantId: ctx.tenantId,
        branchId: input.branchId,
        fiscalYearId: activeFy.id,
        categoryId: input.categoryId || null,
        costCategory: input.costCategory,
        vendorId: input.vendorId || null,
        vendorName: resolvedVendorName,
        billNumber: input.billNumber?.trim() || null,
        expenseDateBs: bsIso,
        expenseDateAd: input.expenseDateAd,
        dueDateAd: input.dueDateAd || null,
        subtotalPaisa: input.subtotalPaisa,
        vatPaisa: vat,
        totalPaisa: total,
        paymentMethod: input.paymentMethod || 'CASH',
        paymentStatus: input.paymentStatus,
        approvalStatus: input.approvalStatus ?? 'APPROVED',
        isDirectEventCost: Boolean(input.isDirectEventCost),
        reservationId: input.reservationId || null,
        attachmentPath: input.attachmentPath || null,
        notes: input.notes?.trim() || null,
        recordedBy: ctx.userId,
      })
      .returning();

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'EXPENSE_RECORDED',
      entityType: 'expense',
      entityId: created!.id,
      metadata: {
        costCategory: input.costCategory,
        vendorName: resolvedVendorName,
        totalPaisa: total.toString(),
        paymentStatus: input.paymentStatus,
      },
      ipAddress,
    });
    return { id: created!.id, totalPaisa: total.toString() };
  });
}

export async function updateExpenseStatus(
  ctx: { tenantId: string; userId: string },
  id: string,
  patch: {
    approvalStatus?: 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED';
    paymentStatus?: 'UNPAID' | 'PARTIAL' | 'PAID';
    paymentMethod?: string | null;
  },
  ipAddress?: string | null,
) {
  return withTenantTx(ctx, async (tx) => {
    const [existing] = await tx
      .select()
      .from(expenses)
      .where(and(eq(expenses.id, id), eq(expenses.tenantId, ctx.tenantId)))
      .limit(1);
    if (!existing) return null;

    const [updated] = await tx
      .update(expenses)
      .set({
        approvalStatus: patch.approvalStatus ?? existing.approvalStatus,
        paymentStatus: patch.paymentStatus ?? existing.paymentStatus,
        paymentMethod: patch.paymentMethod !== undefined ? patch.paymentMethod : existing.paymentMethod,
      })
      .where(and(eq(expenses.id, id), eq(expenses.tenantId, ctx.tenantId)))
      .returning();

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'EXPENSE_UPDATED',
      entityType: 'expense',
      entityId: id,
      metadata: patch,
      ipAddress,
    });
    return updated!;
  });
}
