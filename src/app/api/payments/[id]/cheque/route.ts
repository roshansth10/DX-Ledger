import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  extractClientIp,
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { updateChequeStatus } from '@/modules/billing/payments';

const schema = z.object({
  status: z.enum(['CLEARED', 'BOUNCED']),
  reason: z.string().max(300).optional(),
});

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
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
    return NextResponse.json({ error: 'Invalid cheque status' }, { status: 400 });
  }

  const res = await updateChequeStatus(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    id,
    parsed.data.status,
    parsed.data.reason,
    extractClientIp(req),
  );
  if (!res.ok) {
    return NextResponse.json({ error: 'Cheque payment not found' }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
