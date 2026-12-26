import { NextResponse } from 'next/server';
import {
  extractClientIp,
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { duplicateQuotation } from '@/modules/billing/quotations';

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'quotations:manage');
  if (permErr) return permErr;

  const { id } = await context.params;
  const res = await duplicateQuotation(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    id,
    extractClientIp(req),
  );
  if (!res) return NextResponse.json({ error: 'Quotation not found' }, { status: 404 });
  return NextResponse.json(res, { status: 201 });
}
