import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  extractClientIp,
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { updateQuotationStatus } from '@/modules/billing/quotations';

const patchSchema = z.object({
  status: z.enum(['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED']),
});

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'quotations:manage');
  if (permErr) return permErr;

  const { id } = await context.params;
  const parsed = patchSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid status' }, { status: 400 });

  const res = await updateQuotationStatus(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    id,
    parsed.data.status,
    extractClientIp(req),
  );
  if (!res.ok) {
    return NextResponse.json(
      { error: res.error === 'ALREADY_CONVERTED' ? 'Quotation already converted' : 'Not found' },
      { status: res.error === 'ALREADY_CONVERTED' ? 409 : 404 },
    );
  }
  return NextResponse.json({ ok: true });
}
