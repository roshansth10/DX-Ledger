import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  extractClientIp,
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { reverseVendorPayment } from '@/modules/billing/purchases';

const schema = z.object({ reason: z.string().min(3).max(500) });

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
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Reversal reason is required' }, { status: 400 });

  const res = await reverseVendorPayment(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    id,
    parsed.data.reason,
    extractClientIp(req),
  );
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.error === 'NOT_FOUND' ? 404 : 409 });
  }
  return NextResponse.json(res);
}
