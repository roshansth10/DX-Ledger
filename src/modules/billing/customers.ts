import { and, asc, desc, eq, ilike, isNull, or } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import {
  creditNotes,
  customers,
  debitNotes,
  invoices,
  paymentAllocations,
  payments,
  quotations,
} from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';

export interface CustomerSummaryDto {
  id: string;
  code: string | null;
  name: string;
  customerType: 'INDIVIDUAL' | 'BUSINESS';
  panVatNumber: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  creditLimitPaisa: string;
  defaultPaymentTermsDays: number;
  openingBalancePaisa: string;
  openingBalanceDate: string | null;
  openingBalanceNote: string | null;
  notes: string | null;
  isActive: boolean;
  totalInvoicedPaisa: string;
  totalAllocatedPaisa: string;
  unallocatedAdvancesPaisa: string;
  securityDepositsPaisa: string;
  outstandingBalancePaisa: string;
}

export interface CustomerStatementEntry {
  dateAd: string;
  dateBs: string;
  type: 'OPENING' | 'INVOICE' | 'PAYMENT' | 'CREDIT_NOTE' | 'DEBIT_NOTE';
  reference: string;
  description: string;
  debitPaisa: string;
  creditPaisa: string;
  runningBalancePaisa: string;
}

export interface CustomerDetailDto extends CustomerSummaryDto {
  invoices: Array<{
    id: string;
    invoiceNumber: string | null;
    status: string;
    invoiceDateBs: string;
    invoiceDateAd: string;
    dueDateAd: string | null;
    grandTotalPaisa: string;
    allocatedPaisa: string;
    balancePaisa: string;
  }>;
  quotations: Array<{
    id: string;
    quoteNumber: string;
    status: string;
    quoteDateBs: string;
    quoteDateAd: string;
    grandTotalPaisa: string;
  }>;
  payments: Array<{
    id: string;
    receiptNumber: string;
    ledgerType: string;
    method: string;
    amountPaisa: string;
    allocatedPaisa: string;
    paymentDateBs: string;
    paymentDateAd: string;
    reversedAt: string | null;
  }>;
  statement: CustomerStatementEntry[];
}

export async function listCustomers(
  ctx: { tenantId: string; userId: string },
  options: { search?: string; includeArchived?: boolean; type?: string } = {},
): Promise<CustomerSummaryDto[]> {
  return withTenantTx(ctx, async (tx) => {
    const conditions = [eq(customers.tenantId, ctx.tenantId)];
    if (!options.includeArchived) {
      conditions.push(eq(customers.isActive, true));
    }
    if (options.type === 'INDIVIDUAL' || options.type === 'BUSINESS') {
      conditions.push(eq(customers.customerType, options.type));
    }
    if (options.search?.trim()) {
      const pattern = `%${options.search.trim()}%`;
      conditions.push(
        or(
          ilike(customers.name, pattern),
          ilike(customers.phone, pattern),
          ilike(customers.email, pattern),
          ilike(customers.panVatNumber, pattern),
          ilike(customers.code, pattern),
        )!,
      );
    }

    const custRows = await tx
      .select()
      .from(customers)
      .where(and(...conditions))
      .orderBy(asc(customers.name));

    const invRows = await tx
      .select({
        id: invoices.id,
        customerId: invoices.customerId,
        grandTotalPaisa: invoices.grandTotalPaisa,
      })
      .from(invoices)
      .where(and(eq(invoices.tenantId, ctx.tenantId), eq(invoices.status, 'ISSUED')));

    const cnRows = await tx
      .select({ customerId: creditNotes.customerId, grandTotalPaisa: creditNotes.grandTotalPaisa })
      .from(creditNotes)
      .where(and(eq(creditNotes.tenantId, ctx.tenantId), eq(creditNotes.status, 'ISSUED')));

    const dnRows = await tx
      .select({ customerId: debitNotes.customerId, grandTotalPaisa: debitNotes.grandTotalPaisa })
      .from(debitNotes)
      .where(and(eq(debitNotes.tenantId, ctx.tenantId), eq(debitNotes.status, 'ISSUED')));

    const payRows = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.tenantId, ctx.tenantId), isNull(payments.reversedAt)));

    const allocRows = await tx
      .select()
      .from(paymentAllocations)
      .where(and(eq(paymentAllocations.tenantId, ctx.tenantId), isNull(paymentAllocations.reversedAt)));

    const allocByPayment = new Map<string, bigint>();
    const allocByInvoice = new Map<string, bigint>();
    for (const a of allocRows) {
      allocByPayment.set(a.paymentId, (allocByPayment.get(a.paymentId) ?? 0n) + a.allocatedPaisa);
      allocByInvoice.set(a.invoiceId, (allocByInvoice.get(a.invoiceId) ?? 0n) + a.allocatedPaisa);
    }

    const invoicedByCust = new Map<string, bigint>();
    const allocatedInvByCust = new Map<string, bigint>();
    for (const inv of invRows) {
      invoicedByCust.set(inv.customerId, (invoicedByCust.get(inv.customerId) ?? 0n) + inv.grandTotalPaisa);
      allocatedInvByCust.set(
        inv.customerId,
        (allocatedInvByCust.get(inv.customerId) ?? 0n) + (allocByInvoice.get(inv.id) ?? 0n),
      );
    }

    const cnByCust = new Map<string, bigint>();
    for (const cn of cnRows) {
      cnByCust.set(cn.customerId, (cnByCust.get(cn.customerId) ?? 0n) + cn.grandTotalPaisa);
    }
    const dnByCust = new Map<string, bigint>();
    for (const dn of dnRows) {
      dnByCust.set(dn.customerId, (dnByCust.get(dn.customerId) ?? 0n) + dn.grandTotalPaisa);
    }

    const advancesByCust = new Map<string, bigint>();
    const depositsByCust = new Map<string, bigint>();
    for (const p of payRows) {
      if (p.chequeStatus === 'BOUNCED') continue;
      if (p.ledgerType === 'SECURITY_DEPOSIT') {
        depositsByCust.set(p.customerId, (depositsByCust.get(p.customerId) ?? 0n) + p.amountPaisa);
      } else if (p.ledgerType === 'CUSTOMER_ADVANCE') {
        const used = allocByPayment.get(p.id) ?? 0n;
        const unalloc = p.amountPaisa > used ? p.amountPaisa - used : 0n;
        advancesByCust.set(p.customerId, (advancesByCust.get(p.customerId) ?? 0n) + unalloc);
      }
    }

    return custRows.map((c) => {
      const invoiced = invoicedByCust.get(c.id) ?? 0n;
      const alloc = allocatedInvByCust.get(c.id) ?? 0n;
      const cn = cnByCust.get(c.id) ?? 0n;
      const dn = dnByCust.get(c.id) ?? 0n;
      const rawOutstanding = c.openingBalancePaisa + invoiced + dn - cn - alloc;
      return {
        id: c.id,
        code: c.code,
        name: c.name,
        customerType: c.customerType,
        panVatNumber: c.panVatNumber,
        phone: c.phone,
        email: c.email,
        address: c.address,
        creditLimitPaisa: c.creditLimitPaisa.toString(),
        defaultPaymentTermsDays: c.defaultPaymentTermsDays,
        openingBalancePaisa: c.openingBalancePaisa.toString(),
        openingBalanceDate: c.openingBalanceDate,
        openingBalanceNote: c.openingBalanceNote,
        notes: c.notes,
        isActive: c.isActive,
        totalInvoicedPaisa: invoiced.toString(),
        totalAllocatedPaisa: alloc.toString(),
        unallocatedAdvancesPaisa: (advancesByCust.get(c.id) ?? 0n).toString(),
        securityDepositsPaisa: (depositsByCust.get(c.id) ?? 0n).toString(),
        outstandingBalancePaisa: (rawOutstanding > 0n ? rawOutstanding : 0n).toString(),
      };
    });
  });
}

export async function getCustomerDetail(
  ctx: { tenantId: string; userId: string },
  customerId: string,
): Promise<CustomerDetailDto | null> {
  return withTenantTx(ctx, async (tx) => {
    const [c] = await tx
      .select()
      .from(customers)
      .where(and(eq(customers.id, customerId), eq(customers.tenantId, ctx.tenantId)))
      .limit(1);
    if (!c) return null;

    const invRows = await tx
      .select()
      .from(invoices)
      .where(and(eq(invoices.tenantId, ctx.tenantId), eq(invoices.customerId, customerId)))
      .orderBy(desc(invoices.invoiceDateAd), desc(invoices.createdAt));

    const quoteRows = await tx
      .select()
      .from(quotations)
      .where(and(eq(quotations.tenantId, ctx.tenantId), eq(quotations.customerId, customerId)))
      .orderBy(desc(quotations.quoteDateAd));

    const payRows = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.tenantId, ctx.tenantId), eq(payments.customerId, customerId)))
      .orderBy(desc(payments.paymentDateAd));

    const allocRows = await tx
      .select()
      .from(paymentAllocations)
      .where(and(eq(paymentAllocations.tenantId, ctx.tenantId), isNull(paymentAllocations.reversedAt)));

    const cnRows = await tx
      .select()
      .from(creditNotes)
      .where(
        and(
          eq(creditNotes.tenantId, ctx.tenantId),
          eq(creditNotes.customerId, customerId),
          eq(creditNotes.status, 'ISSUED'),
        ),
      );

    const dnRows = await tx
      .select()
      .from(debitNotes)
      .where(
        and(
          eq(debitNotes.tenantId, ctx.tenantId),
          eq(debitNotes.customerId, customerId),
          eq(debitNotes.status, 'ISSUED'),
        ),
      );

    const allocByInvoice = new Map<string, bigint>();
    const allocByPayment = new Map<string, bigint>();
    for (const a of allocRows) {
      allocByInvoice.set(a.invoiceId, (allocByInvoice.get(a.invoiceId) ?? 0n) + a.allocatedPaisa);
      allocByPayment.set(a.paymentId, (allocByPayment.get(a.paymentId) ?? 0n) + a.allocatedPaisa);
    }

    let totalInvoiced = 0n;
    let totalAllocated = 0n;
    for (const inv of invRows) {
      if (inv.status !== 'ISSUED') continue;
      totalInvoiced += inv.grandTotalPaisa;
      totalAllocated += allocByInvoice.get(inv.id) ?? 0n;
    }

    let unallocatedAdvances = 0n;
    let securityDeposits = 0n;
    for (const p of payRows) {
      if (p.reversedAt || p.chequeStatus === 'BOUNCED') continue;
      if (p.ledgerType === 'SECURITY_DEPOSIT') {
        securityDeposits += p.amountPaisa;
      } else if (p.ledgerType === 'CUSTOMER_ADVANCE') {
        const used = allocByPayment.get(p.id) ?? 0n;
        if (p.amountPaisa > used) unallocatedAdvances += p.amountPaisa - used;
      }
    }

    const totalCn = cnRows.reduce((s, r) => s + r.grandTotalPaisa, 0n);
    const totalDn = dnRows.reduce((s, r) => s + r.grandTotalPaisa, 0n);
    const netOutstanding = c.openingBalancePaisa + totalInvoiced + totalDn - totalCn - totalAllocated;

    // Build chronological receivable statement (excluding refundable security deposits)
    type RawStmt = {
      sortDate: string;
      order: number;
      dateBs: string;
      type: CustomerStatementEntry['type'];
      reference: string;
      description: string;
      debit: bigint;
      credit: bigint;
    };
    const rawEntries: RawStmt[] = [];

    if (c.openingBalancePaisa !== 0n) {
      rawEntries.push({
        sortDate: c.openingBalanceDate ?? '1970-01-01',
        order: 0,
        dateBs: 'Opening',
        type: 'OPENING',
        reference: 'OPEN-BAL',
        description: c.openingBalanceNote ?? 'Opening receivable balance',
        debit: c.openingBalancePaisa > 0n ? c.openingBalancePaisa : 0n,
        credit: c.openingBalancePaisa < 0n ? -c.openingBalancePaisa : 0n,
      });
    }

    for (const inv of invRows) {
      if (inv.status !== 'ISSUED') continue;
      rawEntries.push({
        sortDate: inv.invoiceDateAd,
        order: 1,
        dateBs: inv.invoiceDateBs,
        type: 'INVOICE',
        reference: inv.invoiceNumber ?? 'DRAFT',
        description: `Invoice (${inv.invoiceType.replace('_', ' ')})`,
        debit: inv.grandTotalPaisa,
        credit: 0n,
      });
    }
    for (const dn of dnRows) {
      rawEntries.push({
        sortDate: dn.noteDateAd,
        order: 2,
        dateBs: dn.noteDateBs,
        type: 'DEBIT_NOTE',
        reference: dn.noteNumber ?? 'DN',
        description: `Debit note: ${dn.reason}`,
        debit: dn.grandTotalPaisa,
        credit: 0n,
      });
    }
    for (const cn of cnRows) {
      rawEntries.push({
        sortDate: cn.noteDateAd,
        order: 3,
        dateBs: cn.noteDateBs,
        type: 'CREDIT_NOTE',
        reference: cn.noteNumber ?? 'CN',
        description: `Credit note: ${cn.reason}`,
        debit: 0n,
        credit: cn.grandTotalPaisa,
      });
    }
    for (const p of payRows) {
      if (p.reversedAt || p.chequeStatus === 'BOUNCED' || p.ledgerType === 'SECURITY_DEPOSIT') continue;
      rawEntries.push({
        sortDate: p.paymentDateAd,
        order: 4,
        dateBs: p.paymentDateBs,
        type: 'PAYMENT',
        reference: p.receiptNumber,
        description: `${p.ledgerType.replace('_', ' ')} (${p.method.replace('_', ' ')})`,
        debit: p.ledgerType === 'REFUND' ? p.amountPaisa : 0n,
        credit: p.ledgerType === 'REFUND' ? 0n : p.amountPaisa,
      });
    }

    rawEntries.sort((a, b) => a.sortDate.localeCompare(b.sortDate) || a.order - b.order);

    let running = 0n;
    const statement: CustomerStatementEntry[] = rawEntries.map((e) => {
      running = running + e.debit - e.credit;
      return {
        dateAd: e.sortDate,
        dateBs: e.dateBs,
        type: e.type,
        reference: e.reference,
        description: e.description,
        debitPaisa: e.debit.toString(),
        creditPaisa: e.credit.toString(),
        runningBalancePaisa: running.toString(),
      };
    });

    return {
      id: c.id,
      code: c.code,
      name: c.name,
      customerType: c.customerType,
      panVatNumber: c.panVatNumber,
      phone: c.phone,
      email: c.email,
      address: c.address,
      creditLimitPaisa: c.creditLimitPaisa.toString(),
      defaultPaymentTermsDays: c.defaultPaymentTermsDays,
      openingBalancePaisa: c.openingBalancePaisa.toString(),
      openingBalanceDate: c.openingBalanceDate,
      openingBalanceNote: c.openingBalanceNote,
      notes: c.notes,
      isActive: c.isActive,
      totalInvoicedPaisa: totalInvoiced.toString(),
      totalAllocatedPaisa: totalAllocated.toString(),
      unallocatedAdvancesPaisa: unallocatedAdvances.toString(),
      securityDepositsPaisa: securityDeposits.toString(),
      outstandingBalancePaisa: (netOutstanding > 0n ? netOutstanding : 0n).toString(),
      invoices: invRows.map((inv) => {
        const paid = allocByInvoice.get(inv.id) ?? 0n;
        const bal = inv.grandTotalPaisa > paid ? inv.grandTotalPaisa - paid : 0n;
        return {
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          status: inv.status,
          invoiceDateBs: inv.invoiceDateBs,
          invoiceDateAd: inv.invoiceDateAd,
          dueDateAd: inv.dueDateAd,
          grandTotalPaisa: inv.grandTotalPaisa.toString(),
          allocatedPaisa: paid.toString(),
          balancePaisa: bal.toString(),
        };
      }),
      quotations: quoteRows.map((q) => ({
        id: q.id,
        quoteNumber: q.quoteNumber,
        status: q.status,
        quoteDateBs: q.quoteDateBs,
        quoteDateAd: q.quoteDateAd,
        grandTotalPaisa: q.grandTotalPaisa.toString(),
      })),
      payments: payRows.map((p) => ({
        id: p.id,
        receiptNumber: p.receiptNumber,
        ledgerType: p.ledgerType,
        method: p.method,
        amountPaisa: p.amountPaisa.toString(),
        allocatedPaisa: (allocByPayment.get(p.id) ?? 0n).toString(),
        paymentDateBs: p.paymentDateBs,
        paymentDateAd: p.paymentDateAd,
        reversedAt: p.reversedAt ? p.reversedAt.toISOString() : null,
      })),
      statement,
    };
  });
}

export async function createCustomer(
  ctx: { tenantId: string; userId: string },
  input: {
    code?: string | null;
    name: string;
    customerType: 'INDIVIDUAL' | 'BUSINESS';
    panVatNumber?: string | null;
    phone?: string | null;
    email?: string | null;
    address?: string | null;
    creditLimitPaisa?: bigint;
    defaultPaymentTermsDays?: number;
    openingBalancePaisa?: bigint;
    openingBalanceDate?: string | null;
    openingBalanceNote?: string | null;
    notes?: string | null;
  },
  ipAddress?: string | null,
) {
  return withTenantTx(ctx, async (tx) => {
    const [row] = await tx
      .insert(customers)
      .values({
        tenantId: ctx.tenantId,
        code: input.code?.trim() || null,
        name: input.name.trim(),
        customerType: input.customerType,
        panVatNumber: input.panVatNumber?.trim() || null,
        phone: input.phone?.trim() || null,
        email: input.email?.trim() || null,
        address: input.address?.trim() || null,
        creditLimitPaisa: input.creditLimitPaisa ?? 0n,
        defaultPaymentTermsDays: input.defaultPaymentTermsDays ?? 15,
        openingBalancePaisa: input.openingBalancePaisa ?? 0n,
        openingBalanceDate: input.openingBalanceDate || null,
        openingBalanceNote: input.openingBalanceNote?.trim() || null,
        notes: input.notes?.trim() || null,
      })
      .returning();

    if (!row) throw new Error('Failed to create customer');

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'CUSTOMER_CREATED',
      entityType: 'customer',
      entityId: row.id,
      metadata: { name: row.name, customerType: row.customerType },
      ipAddress,
    });

    return {
      ...row,
      creditLimitPaisa: row.creditLimitPaisa.toString(),
      openingBalancePaisa: row.openingBalancePaisa.toString(),
    };
  });
}

export async function updateCustomer(
  ctx: { tenantId: string; userId: string },
  id: string,
  input: Partial<{
    code: string | null;
    name: string;
    customerType: 'INDIVIDUAL' | 'BUSINESS';
    panVatNumber: string | null;
    phone: string | null;
    email: string | null;
    address: string | null;
    creditLimitPaisa: bigint;
    defaultPaymentTermsDays: number;
    notes: string | null;
    isActive: boolean;
  }>,
  ipAddress?: string | null,
) {
  return withTenantTx(ctx, async (tx) => {
    const [row] = await tx
      .update(customers)
      .set({
        ...(input.code !== undefined ? { code: input.code?.trim() || null } : {}),
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.customerType !== undefined ? { customerType: input.customerType } : {}),
        ...(input.panVatNumber !== undefined ? { panVatNumber: input.panVatNumber?.trim() || null } : {}),
        ...(input.phone !== undefined ? { phone: input.phone?.trim() || null } : {}),
        ...(input.email !== undefined ? { email: input.email?.trim() || null } : {}),
        ...(input.address !== undefined ? { address: input.address?.trim() || null } : {}),
        ...(input.creditLimitPaisa !== undefined ? { creditLimitPaisa: input.creditLimitPaisa } : {}),
        ...(input.defaultPaymentTermsDays !== undefined
          ? { defaultPaymentTermsDays: input.defaultPaymentTermsDays }
          : {}),
        ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
        ...(input.isActive !== undefined
          ? { isActive: input.isActive, archivedAt: input.isActive ? null : new Date() }
          : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(customers.id, id), eq(customers.tenantId, ctx.tenantId)))
      .returning();

    if (!row) return null;

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: input.isActive === false ? 'CUSTOMER_ARCHIVED' : 'CUSTOMER_UPDATED',
      entityType: 'customer',
      entityId: row.id,
      metadata: { name: row.name, isActive: row.isActive },
      ipAddress,
    });

    return {
      ...row,
      creditLimitPaisa: row.creditLimitPaisa.toString(),
      openingBalancePaisa: row.openingBalancePaisa.toString(),
    };
  });
}

export async function deleteCustomerIfUnused(
  ctx: { tenantId: string; userId: string },
  id: string,
  ipAddress?: string | null,
): Promise<{ deleted: boolean; conflict?: boolean; error?: string }> {
  return withTenantTx(ctx, async (tx) => {
    const [existing] = await tx
      .select({ id: customers.id, name: customers.name })
      .from(customers)
      .where(and(eq(customers.id, id), eq(customers.tenantId, ctx.tenantId)))
      .limit(1);
    if (!existing) return { deleted: false };

    const inv = await tx
      .select({ id: invoices.id })
      .from(invoices)
      .where(and(eq(invoices.tenantId, ctx.tenantId), eq(invoices.customerId, id)))
      .limit(1);
    const pay = await tx
      .select({ id: payments.id })
      .from(payments)
      .where(and(eq(payments.tenantId, ctx.tenantId), eq(payments.customerId, id)))
      .limit(1);
    const qt = await tx
      .select({ id: quotations.id })
      .from(quotations)
      .where(and(eq(quotations.tenantId, ctx.tenantId), eq(quotations.customerId, id)))
      .limit(1);

    if (inv.length > 0 || pay.length > 0 || qt.length > 0) {
      return {
        deleted: false,
        conflict: true,
        error: 'Customer has linked financial documents and cannot be deleted. Archive the customer instead.',
      };
    }

    await tx.delete(customers).where(and(eq(customers.id, id), eq(customers.tenantId, ctx.tenantId)));
    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'CUSTOMER_DELETED',
      entityType: 'customer',
      entityId: id,
      metadata: { name: existing.name },
      ipAddress,
    });
    return { deleted: true };
  });
}
