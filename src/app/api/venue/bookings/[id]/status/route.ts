import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  extractClientIp,
  requireApiAuth,
  requireApiModule,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { transitionBookingStatus } from '@/modules/venue/bookings';

const schema = z.object({
  status: z.enum([
    'DRAFT', 'TENTATIVE_HOLD', 'CONFIRMED', 'IN_PROGRESS',
    'COMPLETED', 'CANCELLED', 'EXPIRED_HOLD', 'MAINTENANCE_BLOCK',
  ]),
  reason: z.string().max(500).optional(),
  extendHoldHours: z.number().int().min(1).max(720).optional(),
});

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const modErr = requireApiModule(auth.ctx, 'venue_banquet');
  if (modErr) return modErr;
  const permErr = requireApiPermission(auth.ctx, 'venue:manage');
  if (permErr) return permErr;

  const { id } = await context.params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

  const res = await transitionBookingStatus(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    id,
    parsed.data.status,
    {
      reason: parsed.data.reason,
      extendHoldHours: parsed.data.extendHoldHours,
      ipAddress: extractClientIp(req),
    },
  );
  if (!res.ok) {
    return NextResponse.json(
      { error: res.message, code: res.code },
      { status: res.code === 'CONFLICT' ? 409 : res.code === 'NOT_FOUND' ? 404 : 400 },
    );
  }
  return NextResponse.json(res);
}
