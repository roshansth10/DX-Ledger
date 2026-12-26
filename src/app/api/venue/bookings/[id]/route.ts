import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  requireApiAuth,
  requireApiModule,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { getBookingDetail, updateBookingOperations } from '@/modules/venue/bookings';

const opsSchema = z.object({
  guaranteedGuests: z.number().int().min(0).nullable().optional(),
  bufferGuests: z.number().int().min(0).optional(),
  actualGuests: z.number().int().min(0).nullable().optional(),
  internalNotes: z.string().max(2000).nullable().optional(),
  customerNotes: z.string().max(2000).nullable().optional(),
  eventTimeline: z.array(z.record(z.string(), z.unknown())).optional(),
  checklist: z.array(z.record(z.string(), z.unknown())).optional(),
  teamAssignments: z.array(z.record(z.string(), z.unknown())).optional(),
});

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const modErr = requireApiModule(auth.ctx, 'venue_banquet');
  if (modErr) return modErr;

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });

  const detail = await getBookingDetail(
    { tenantId: t.tenantId, userId: auth.ctx.userId, role: auth.ctx.role },
    id,
  );
  if (!detail) return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
  return NextResponse.json(detail);
}

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const modErr = requireApiModule(auth.ctx, 'venue_banquet');
  if (modErr) return modErr;

  if (auth.ctx.role === 'CASHIER') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { id } = await context.params;
  const parsed = opsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

  const res = await updateBookingOperations(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    id,
    parsed.data,
  );
  if (!res) return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
  return NextResponse.json(res);
}
