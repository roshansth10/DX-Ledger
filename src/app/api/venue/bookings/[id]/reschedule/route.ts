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
import { rescheduleBooking } from '@/modules/venue/bookings';

const schema = z.object({
  hallIds: z.array(z.string().uuid()).optional(),
  eventDateAd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDateAd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  shiftType: z.enum(['MORNING', 'DAY', 'EVENING', 'FULL_DAY', 'CUSTOM']),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  spansNextDay: z.boolean().optional(),
  reason: z.string().max(500).optional(),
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

  const res = await rescheduleBooking(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    id,
    parsed.data,
    extractClientIp(req),
  );
  if (!res.ok) {
    return NextResponse.json(
      { error: res.message, code: res.code },
      { status: res.code === 'CONFLICT' ? 409 : res.code === 'NOT_FOUND' ? 404 : 400 },
    );
  }
  return NextResponse.json(res);
}
