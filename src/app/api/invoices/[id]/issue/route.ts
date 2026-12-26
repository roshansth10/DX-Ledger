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
import { issueInvoice } from '@/modules/billing/invoices';

const issueSchema = z.object({
  idempotencyKey: z.string().min(8).max(120).optional(),
  allocateAdvances: z
    .array(
      z.object({
        paymentId: z.string().uuid(),
        amount: z.string().min(1),
      }),
    )
    .optional(),
});

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'invoices:issue');
  if (permErr) return permErr;

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid invoice ID' }, { status: 400 });
  }

  let body: unknown = {};
  try {
    const text = await req.text();
    if (text) body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = issueSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed' }, { status: 400 });
  }

  try {
    const res = await issueInvoice(
      { tenantId: t.tenantId, userId: auth.ctx.userId },
      id,
      {
        idempotencyKey: parsed.data.idempotencyKey ?? req.headers.get('idempotency-key') ?? undefined,
        allocateAdvances: parsed.data.allocateAdvances?.map((a) => ({
          paymentId: a.paymentId,
          amountPaisa: nprToPaisa(a.amount),
        })),
        ipAddress: extractClientIp(req),
      },
    );
    if (!res.ok) {
      const status = res.code === 'NOT_FOUND' ? 404 : res.code === 'ALREADY_ISSUED' ? 409 : 400;
      return NextResponse.json({ error: res.message, code: res.code }, { status });
    }
    return NextResponse.json(res);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to issue invoice' },
      { status: 400 },
    );
  }
}
