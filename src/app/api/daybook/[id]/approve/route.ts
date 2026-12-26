import { NextResponse } from 'next/server';
import {
  extractClientIp,
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { approveDaybookSession } from '@/modules/billing/daybook';

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'daybook:approve');
  if (permErr) return permErr;

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });

  const res = await approveDaybookSession(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    id,
    extractClientIp(req),
  );
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.error === 'NOT_FOUND' ? 404 : 409 });
  }
  return NextResponse.json(res);
}
