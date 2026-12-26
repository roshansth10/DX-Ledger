import { NextResponse } from 'next/server';
import { z } from 'zod';
import { decimalQtyToMilli, nprToPaisa } from '@/lib/money';
import {
  extractClientIp,
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { createPurchase, listPurchases } from '@/modules/billing/purchases';

const purchaseSchema = z.object({
  branchId: z.string().uuid(),
  vendorId: z.string().uuid(),
  supplierInvoiceNo: z.string().min(1).max(100),
  purchaseDateAd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueDateAd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
  lines: z
    .array(
      z.object({
        description: z.string().min(1).max(300),
        unit: z.string().min(1).max(40).default('Unit'),
        quantity: z.string().min(1),
        rate: z.string().min(1),
        taxClass: z.enum(['TAXABLE_13', 'EXEMPT', 'NON_VAT']),
      }),
    )
    .min(1),
});

export async function GET(req: Request) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'purchases:manage');
  if (permErr) return permErr;

  const url = new URL(req.url);
  const data = await listPurchases(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    {
      search: url.searchParams.get('search') ?? undefined,
      vendorId: url.searchParams.get('vendorId') ?? undefined,
      dateFrom: url.searchParams.get('dateFrom') ?? undefined,
      dateTo: url.searchParams.get('dateTo') ?? undefined,
    },
  );
  return NextResponse.json(data);
}

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'purchases:manage');
  if (permErr) return permErr;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = purchaseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const res = await createPurchase(
      { tenantId: t.tenantId, userId: auth.ctx.userId },
      {
        branchId: parsed.data.branchId,
        vendorId: parsed.data.vendorId,
        supplierInvoiceNo: parsed.data.supplierInvoiceNo,
        purchaseDateAd: parsed.data.purchaseDateAd,
        dueDateAd: parsed.data.dueDateAd,
        notes: parsed.data.notes,
        lines: parsed.data.lines.map((l) => ({
          description: l.description,
          unit: l.unit,
          quantityMilli: decimalQtyToMilli(l.quantity),
          ratePaisa: nprToPaisa(l.rate),
          taxClass: l.taxClass,
        })),
      },
      extractClientIp(req),
    );
    if (!res.ok) {
      const status = res.code === 'DUPLICATE_BILL' ? 409 : res.code === 'NOT_FOUND' ? 404 : 400;
      return NextResponse.json({ error: res.message, code: res.code }, { status });
    }
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to record purchase' },
      { status: 400 },
    );
  }
}
