import { and, desc, eq, ilike, isNull, or } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import { expenses, purchases, vendorPayments, vendors } from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';

export interface VendorListRowDto {
  id: string;
  code: string | null;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  panVatNumber: string | null;
  paymentTermsDays: number;
  notes: string | null;
  isActive: boolean;
  totalPurchasedPaisa: string;
  totalPaidPaisa: string;
  payableBalancePaisa: string;
  purchaseCount: number;
}

export async function listVendors(
  ctx: { tenantId: string; userId: string },
  filters: { search?: string; includeArchived?: boolean } = {},
): Promise<VendorListRowDto[]> {
  return withTenantTx(ctx, async (tx) => {
    const conds = [eq(vendors.tenantId, ctx.tenantId)];
    if (!filters.includeArchived) conds.push(eq(vendors.isActive, true));
    if (filters.search?.trim()) {
      const p = `%${filters.search.trim()}%`;
      conds.push(
        or(
          ilike(vendors.name, p),
          ilike(vendors.code, p),
          ilike(vendors.phone, p),
          ilike(vendors.panVatNumber, p),
        )!,
      );
    }

    const vRows = await tx
      .select()
      .from(vendors)
      .where(and(...conds))
      .orderBy(desc(vendors.createdAt));

    const pRows = await tx
      .select({
        vendorId: purchases.vendorId,
        totalPaisa: purchases.totalPaisa,
      })
      .from(purchases)
      .where(eq(purchases.tenantId, ctx.tenantId));

    const vpRows = await tx
      .select({
        vendorId: vendorPayments.vendorId,
        amountPaisa: vendorPayments.amountPaisa,
      })
      .from(vendorPayments)
      .where(and(eq(vendorPayments.tenantId, ctx.tenantId), isNull(vendorPayments.reversedAt)));

    const purByVendor = new Map<string, { sum: bigint; cnt: number }>();
    for (const r of pRows) {
      const cur = purByVendor.get(r.vendorId) ?? { sum: 0n, cnt: 0 };
      cur.sum += r.totalPaisa;
      cur.cnt += 1;
      purByVendor.set(r.vendorId, cur);
    }

    const paidByVendor = new Map<string, bigint>();
    for (const r of vpRows) {
      paidByVendor.set(r.vendorId, (paidByVendor.get(r.vendorId) ?? 0n) + r.amountPaisa);
    }

    return vRows.map((v) => {
      const pur = purByVendor.get(v.id) ?? { sum: 0n, cnt: 0 };
      const paid = paidByVendor.get(v.id) ?? 0n;
      const bal = pur.sum > paid ? pur.sum - paid : 0n;
      return {
        id: v.id,
        code: v.code,
        name: v.name,
        contactPerson: v.contactPerson,
        phone: v.phone,
        email: v.email,
        address: v.address,
        panVatNumber: v.panVatNumber,
        paymentTermsDays: v.paymentTermsDays,
        notes: v.notes,
        isActive: v.isActive,
        totalPurchasedPaisa: pur.sum.toString(),
        totalPaidPaisa: paid.toString(),
        payableBalancePaisa: bal.toString(),
        purchaseCount: pur.cnt,
      };
    });
  });
}

export async function getVendorDetail(
  ctx: { tenantId: string; userId: string },
  vendorId: string,
) {
  return withTenantTx(ctx, async (tx) => {
    const [vendor] = await tx
      .select()
      .from(vendors)
      .where(and(eq(vendors.id, vendorId), eq(vendors.tenantId, ctx.tenantId)))
      .limit(1);
    if (!vendor) return null;

    const pRows = await tx
      .select()
      .from(purchases)
      .where(and(eq(purchases.tenantId, ctx.tenantId), eq(purchases.vendorId, vendorId)))
      .orderBy(desc(purchases.purchaseDateAd));

    const vpRows = await tx
      .select()
      .from(vendorPayments)
      .where(and(eq(vendorPayments.tenantId, ctx.tenantId), eq(vendorPayments.vendorId, vendorId)))
      .orderBy(desc(vendorPayments.paymentDateAd));

    const totalPurchased = pRows.reduce((s, r) => s + r.totalPaisa, 0n);
    const totalPaid = vpRows.filter((r) => !r.reversedAt).reduce((s, r) => s + r.amountPaisa, 0n);

    return {
      vendor,
      summary: {
        totalPurchasedPaisa: totalPurchased.toString(),
        totalPaidPaisa: totalPaid.toString(),
        payableBalancePaisa: (totalPurchased > totalPaid ? totalPurchased - totalPaid : 0n).toString(),
      },
      purchases: pRows.map((p) => ({
        ...p,
        subtotalPaisa: p.subtotalPaisa.toString(),
        taxablePaisa: p.taxablePaisa.toString(),
        exemptPaisa: p.exemptPaisa.toString(),
        vatPaisa: p.vatPaisa.toString(),
        totalPaisa: p.totalPaisa.toString(),
      })),
      payments: vpRows.map((vp) => ({
        ...vp,
        amountPaisa: vp.amountPaisa.toString(),
        reversedAt: vp.reversedAt ? vp.reversedAt.toISOString() : null,
      })),
    };
  });
}

export async function createVendor(
  ctx: { tenantId: string; userId: string },
  input: {
    code?: string | null;
    name: string;
    contactPerson?: string | null;
    phone?: string | null;
    email?: string | null;
    address?: string | null;
    panVatNumber?: string | null;
    paymentTermsDays?: number;
    notes?: string | null;
  },
  ipAddress?: string | null,
) {
  return withTenantTx(ctx, async (tx) => {
    const [created] = await tx
      .insert(vendors)
      .values({
        tenantId: ctx.tenantId,
        code: input.code?.trim() || null,
        name: input.name.trim(),
        contactPerson: input.contactPerson?.trim() || null,
        phone: input.phone?.trim() || null,
        email: input.email?.trim() || null,
        address: input.address?.trim() || null,
        panVatNumber: input.panVatNumber?.trim() || null,
        paymentTermsDays: input.paymentTermsDays ?? 15,
        notes: input.notes?.trim() || null,
      })
      .returning();

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'VENDOR_CREATED',
      entityType: 'vendor',
      entityId: created!.id,
      metadata: { name: created!.name, panVatNumber: created!.panVatNumber },
      ipAddress,
    });
    return created!;
  });
}

export async function updateVendor(
  ctx: { tenantId: string; userId: string },
  id: string,
  input: {
    code?: string | null;
    name?: string;
    contactPerson?: string | null;
    phone?: string | null;
    email?: string | null;
    address?: string | null;
    panVatNumber?: string | null;
    paymentTermsDays?: number;
    notes?: string | null;
    isActive?: boolean;
  },
  ipAddress?: string | null,
) {
  return withTenantTx(ctx, async (tx) => {
    const [existing] = await tx
      .select()
      .from(vendors)
      .where(and(eq(vendors.id, id), eq(vendors.tenantId, ctx.tenantId)))
      .limit(1);
    if (!existing) return null;

    const [updated] = await tx
      .update(vendors)
      .set({
        code: input.code !== undefined ? input.code?.trim() || null : existing.code,
        name: input.name !== undefined ? input.name.trim() : existing.name,
        contactPerson:
          input.contactPerson !== undefined
            ? input.contactPerson?.trim() || null
            : existing.contactPerson,
        phone: input.phone !== undefined ? input.phone?.trim() || null : existing.phone,
        email: input.email !== undefined ? input.email?.trim() || null : existing.email,
        address: input.address !== undefined ? input.address?.trim() || null : existing.address,
        panVatNumber:
          input.panVatNumber !== undefined
            ? input.panVatNumber?.trim() || null
            : existing.panVatNumber,
        paymentTermsDays: input.paymentTermsDays ?? existing.paymentTermsDays,
        notes: input.notes !== undefined ? input.notes?.trim() || null : existing.notes,
        isActive: input.isActive !== undefined ? input.isActive : existing.isActive,
        archivedAt:
          input.isActive === false
            ? new Date()
            : input.isActive === true
              ? null
              : existing.archivedAt,
        updatedAt: new Date(),
      })
      .where(and(eq(vendors.id, id), eq(vendors.tenantId, ctx.tenantId)))
      .returning();

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'VENDOR_UPDATED',
      entityType: 'vendor',
      entityId: id,
      metadata: { name: updated!.name, isActive: updated!.isActive },
      ipAddress,
    });
    return updated!;
  });
}

export async function archiveOrDeleteVendor(
  ctx: { tenantId: string; userId: string },
  id: string,
  ipAddress?: string | null,
): Promise<{ ok: boolean; action?: 'DELETED' | 'ARCHIVED'; error?: 'NOT_FOUND' }> {
  return withTenantTx(ctx, async (tx) => {
    const [existing] = await tx
      .select({ id: vendors.id, name: vendors.name })
      .from(vendors)
      .where(and(eq(vendors.id, id), eq(vendors.tenantId, ctx.tenantId)))
      .limit(1);
    if (!existing) return { ok: false, error: 'NOT_FOUND' };

    const [linkedPurchase] = await tx
      .select({ id: purchases.id })
      .from(purchases)
      .where(and(eq(purchases.tenantId, ctx.tenantId), eq(purchases.vendorId, id)))
      .limit(1);
    const [linkedPayment] = await tx
      .select({ id: vendorPayments.id })
      .from(vendorPayments)
      .where(and(eq(vendorPayments.tenantId, ctx.tenantId), eq(vendorPayments.vendorId, id)))
      .limit(1);
    const [linkedExpense] = await tx
      .select({ id: expenses.id })
      .from(expenses)
      .where(and(eq(expenses.tenantId, ctx.tenantId), eq(expenses.vendorId, id)))
      .limit(1);

    if (linkedPurchase || linkedPayment || linkedExpense) {
      await tx
        .update(vendors)
        .set({ isActive: false, archivedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(vendors.id, id), eq(vendors.tenantId, ctx.tenantId)));
      await writeAuditLog(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'VENDOR_ARCHIVED',
        entityType: 'vendor',
        entityId: id,
        metadata: { name: existing.name },
        ipAddress,
      });
      return { ok: true, action: 'ARCHIVED' };
    }

    await tx
      .delete(vendors)
      .where(and(eq(vendors.id, id), eq(vendors.tenantId, ctx.tenantId)));
    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'VENDOR_DELETED',
      entityType: 'vendor',
      entityId: id,
      metadata: { name: existing.name },
      ipAddress,
    });
    return { ok: true, action: 'DELETED' };
  });
}
