import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  extractClientIp,
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { reversePayment } from '@/modules/billing/payments';

const schema = z.object({
  reason: z.string().min(3).max(400),
});

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'payments:reverse');
  if (permErr) return permErr;

  const { id } = await context.params;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: 'A reversal reason (min 3 chars) is required' }, { status: 400 });
  }

  const res = await reversePayment(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    id,
    parsed.data.reason,
    extractClientIp(req),
  );
  if (!res.ok) {
    return NextResponse.json(
      { error: res.error === 'ALREADY_REVERSED' ? 'Payment already reversed' : 'Payment not found' },
      { status: res.error === 'ALREADY_REVERSED' ? 409 : 404 },
    );
  }
  return NextResponse.json({ ok: true });
}
