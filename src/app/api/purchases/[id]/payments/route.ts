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
import { listVendorPayments, recordVendorPayment } from '@/modules/billing/purchases';

const vpSchema = z.object({
  branchId: z.string().uuid(),
  vendorId: z.string().uuid(),
  amount: z.string().min(1),
  method: z.enum(['CASH', 'BANK_TRANSFER', 'FONEPAY_QR', 'ESEWA', 'KHALTI', 'CARD', 'CHEQUE', 'OTHER']),
  paymentDateAd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  referenceNo: z.string().max(100).nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
});

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'purchases:manage');
  if (permErr) return permErr;

  const { id } = await context.params;
  const payments = await listVendorPayments({ tenantId: t.tenantId, userId: auth.ctx.userId });
  return NextResponse.json({ payments: payments.filter((p) => p.purchaseId === id) });
}

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'purchases:manage');
  if (permErr) return permErr;

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid purchase ID' }, { status: 400 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = vpSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

  try {
    const res = await recordVendorPayment(
      { tenantId: t.tenantId, userId: auth.ctx.userId },
      {
        branchId: parsed.data.branchId,
        vendorId: parsed.data.vendorId,
        purchaseId: id,
        amountPaisa: nprToPaisa(parsed.data.amount),
        method: parsed.data.method,
        paymentDateAd: parsed.data.paymentDateAd,
        referenceNo: parsed.data.referenceNo,
        notes: parsed.data.notes,
      },
      extractClientIp(req),
    );
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to record vendor payment' },
      { status: 400 },
    );
  }
}
