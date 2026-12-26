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
import { allocatePaymentToInvoices } from '@/modules/billing/payments';

const schema = z.object({
  allocations: z.array(z.object({ invoiceId: z.string().uuid(), amount: z.string().min(1) })).min(1),
});

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'payments:record');
  if (permErr) return permErr;

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid payment ID' }, { status: 400 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Provide at least one valid allocation' }, { status: 400 });
  }

  try {
    await allocatePaymentToInvoices(
      { tenantId: t.tenantId, userId: auth.ctx.userId },
      id,
      parsed.data.allocations.map((a) => ({
        invoiceId: a.invoiceId,
        amountPaisa: nprToPaisa(a.amount),
      })),
      extractClientIp(req),
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Allocation failed' },
      { status: 400 },
    );
  }
}
