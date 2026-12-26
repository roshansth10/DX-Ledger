import { NextResponse } from 'next/server';
import {
  extractClientIp,
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { convertQuotationToInvoiceDraft } from '@/modules/billing/quotations';

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'invoices:create');
  if (permErr) return permErr;

  const { id } = await context.params;
  const res = await convertQuotationToInvoiceDraft(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    id,
    extractClientIp(req),
  );
  if (!res.ok) {
    return NextResponse.json(
      { error: res.message },
      { status: res.code === 'ALREADY_CONVERTED' ? 409 : 404 },
    );
  }
  return NextResponse.json(res, { status: 201 });
}
