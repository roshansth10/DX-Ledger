import { NextResponse } from 'next/server';
import { z } from 'zod';
import { nprToPaisa } from '@/lib/money';
import {
  extractClientIp,
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { createExpense, listExpenseCategories, listExpenses } from '@/modules/billing/expenses';

const expenseSchema = z.object({
  branchId: z.string().uuid(),
  categoryId: z.string().uuid().nullable().optional(),
  costCategory: z.enum([
    'FOOD',
    'FLOWERS',
    'DECORATION',
    'GAS_FUEL',
    'FREELANCE_WORKERS',
    'EVENT_STAFF',
    'SOUND_LIGHTING',
    'UTILITIES',
    'OVERHEAD',
    'OTHER',
  ]),
  vendorId: z.string().uuid().nullable().optional(),
  vendorName: z.string().max(200).nullable().optional(),
  billNumber: z.string().max(100).nullable().optional(),
  expenseDateAd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueDateAd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  subtotal: z.string().min(1),
  vat: z.string().optional(),
  paymentMethod: z.string().max(40).nullable().optional(),
  paymentStatus: z.enum(['UNPAID', 'PARTIAL', 'PAID']).default('PAID'),
  approvalStatus: z.enum(['DRAFT', 'PENDING', 'APPROVED', 'REJECTED']).optional(),
  isDirectEventCost: z.boolean().optional(),
  notes: z.string().max(1000).nullable().optional(),
});

export async function GET(req: Request) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'expenses:manage');
  if (permErr) return permErr;

  const url = new URL(req.url);
  const [data, categories] = await Promise.all([
    listExpenses(
      { tenantId: t.tenantId, userId: auth.ctx.userId },
      {
        search: url.searchParams.get('search') ?? undefined,
        categoryId: url.searchParams.get('categoryId') ?? undefined,
        paymentStatus: url.searchParams.get('paymentStatus') ?? undefined,
        approvalStatus: url.searchParams.get('approvalStatus') ?? undefined,
        dateFrom: url.searchParams.get('dateFrom') ?? undefined,
        dateTo: url.searchParams.get('dateTo') ?? undefined,
      },
    ),
    listExpenseCategories({ tenantId: t.tenantId, userId: auth.ctx.userId }),
  ]);
  return NextResponse.json({ ...data, categories });
}

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'expenses:manage');
  if (permErr) return permErr;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = expenseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const res = await createExpense(
      { tenantId: t.tenantId, userId: auth.ctx.userId },
      {
        branchId: parsed.data.branchId,
        categoryId: parsed.data.categoryId,
        costCategory: parsed.data.costCategory,
        vendorId: parsed.data.vendorId,
        vendorName: parsed.data.vendorName,
        billNumber: parsed.data.billNumber,
        expenseDateAd: parsed.data.expenseDateAd,
        dueDateAd: parsed.data.dueDateAd,
        subtotalPaisa: nprToPaisa(parsed.data.subtotal),
        vatPaisa: parsed.data.vat ? nprToPaisa(parsed.data.vat) : 0n,
        paymentMethod: parsed.data.paymentMethod,
        paymentStatus: parsed.data.paymentStatus,
        approvalStatus: parsed.data.approvalStatus,
        isDirectEventCost: parsed.data.isDirectEventCost,
        notes: parsed.data.notes,
      },
      extractClientIp(req),
    );
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to record expense' },
      { status: 400 },
    );
  }
}
