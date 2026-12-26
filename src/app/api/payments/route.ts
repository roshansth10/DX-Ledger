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
import { listPayments, recordPayment } from '@/modules/billing/payments';

const createSchema = z.object({
  customerId: z.string().uuid(),
  branchId: z.string().uuid(),
  ledgerType: z.enum(['RECEIVABLE_PAYMENT', 'CUSTOMER_ADVANCE', 'SECURITY_DEPOSIT', 'REFUND']),
  method: z.enum(['CASH', 'BANK_TRANSFER', 'FONEPAY_QR', 'ESEWA', 'KHALTI', 'CARD', 'CHEQUE', 'OTHER']),
  otherMethodLabel: z.string().max(60).nullable().optional(),
  amount: z.string().min(1),
  paymentDateAd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  referenceNo: z.string().max(80).nullable().optional(),
  bankName: z.string().max(120).nullable().optional(),
  chequeNo: z.string().max(60).nullable().optional(),
  chequeDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  taxAlreadyAccounted: z.boolean().optional(),
  taxBase: z.string().optional(),
  taxVat: z.string().optional(),
  notes: z.string().max(500).nullable().optional(),
  idempotencyKey: z.string().max(120).optional(),
  allocations: z
    .array(
      z.object({
        invoiceId: z.string().uuid(),
        amount: z.string().min(1),
      }),
    )
    .optional(),
});

export async function GET(req: Request) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'invoices:read');
  if (permErr) return permErr;

  const url = new URL(req.url);
  const data = await listPayments(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    {
      search: url.searchParams.get('search') ?? undefined,
      ledgerType: url.searchParams.get('ledgerType') ?? undefined,
      method: url.searchParams.get('method') ?? undefined,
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
  const permErr = requireApiPermission(auth.ctx, 'payments:record');
  if (permErr) return permErr;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  try {
    const d = parsed.data;
    const res = await recordPayment(
      { tenantId: t.tenantId, userId: auth.ctx.userId },
      {
        customerId: d.customerId,
        branchId: d.branchId,
        ledgerType: d.ledgerType,
        method: d.method,
        otherMethodLabel: d.otherMethodLabel,
        amountPaisa: nprToPaisa(d.amount),
        paymentDateAd: d.paymentDateAd,
        referenceNo: d.referenceNo,
        bankName: d.bankName,
        chequeNo: d.chequeNo,
        chequeDate: d.chequeDate,
        taxAlreadyAccounted: d.taxAlreadyAccounted,
        taxBasePaisa: d.taxBase ? nprToPaisa(d.taxBase) : 0n,
        taxVatPaisa: d.taxVat ? nprToPaisa(d.taxVat) : 0n,
        notes: d.notes,
        idempotencyKey: d.idempotencyKey ?? req.headers.get('idempotency-key') ?? undefined,
        allocations: d.allocations?.map((a) => ({
          invoiceId: a.invoiceId,
          amountPaisa: nprToPaisa(a.amount),
        })),
        ipAddress: extractClientIp(req),
      },
    );
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to record payment' },
      { status: 400 },
    );
  }
}
