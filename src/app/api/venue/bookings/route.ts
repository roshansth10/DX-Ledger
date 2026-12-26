import { NextResponse } from 'next/server';
import { z } from 'zod';
import { nprToPaisa } from '@/lib/money';
import {
  extractClientIp,
  requireApiAuth,
  requireApiModule,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { createReservation, listCalendarBookings } from '@/modules/venue/bookings';

const createSchema = z.object({
  branchId: z.string().uuid(),
  hallIds: z.array(z.string().uuid()).min(1),
  customerId: z.string().uuid().nullable().optional(),
  eventTitle: z.string().min(1).max(200),
  eventType: z.enum([
    'WEDDING', 'RECEPTION', 'ENGAGEMENT', 'BRATABANDHA', 'BIRTHDAY',
    'ANNIVERSARY', 'CORPORATE', 'CONFERENCE', 'SEMINAR', 'MAINTENANCE', 'OTHER',
  ]),
  eventDateAd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDateAd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  shiftType: z.enum(['MORNING', 'DAY', 'EVENING', 'FULL_DAY', 'CUSTOM']),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  spansNextDay: z.boolean().optional(),
  status: z.enum(['DRAFT', 'TENTATIVE_HOLD', 'CONFIRMED', 'MAINTENANCE_BLOCK']),
  holdHours: z.number().int().min(1).max(720).optional(),
  estimatedGuests: z.number().int().min(0).nullable().optional(),
  guaranteedGuests: z.number().int().min(0).nullable().optional(),
  bufferGuests: z.number().int().min(0).optional(),
  estimatedTotal: z.string().optional(),
  packageSnapshot: z.record(z.string(), z.unknown()).nullable().optional(),
  addonsSnapshot: z.array(z.record(z.string(), z.unknown())).optional(),
  quotationId: z.string().uuid().nullable().optional(),
  inquiryId: z.string().uuid().nullable().optional(),
  internalNotes: z.string().max(1500).nullable().optional(),
  customerNotes: z.string().max(1500).nullable().optional(),
  milestones: z
    .array(
      z.object({
        title: z.string().min(1),
        milestoneType: z.enum(['PERCENT', 'FIXED']),
        percentBps: z.number().int().nullable().optional(),
        amount: z.string(),
        dueDateAd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      }),
    )
    .optional(),
});

export async function GET(req: Request) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const modErr = requireApiModule(auth.ctx, 'venue_banquet');
  if (modErr) return modErr;

  const url = new URL(req.url);
  const bookings = await listCalendarBookings(
    { tenantId: t.tenantId, userId: auth.ctx.userId, role: auth.ctx.role },
    {
      dateFrom: url.searchParams.get('dateFrom') ?? undefined,
      dateTo: url.searchParams.get('dateTo') ?? undefined,
      branchId: url.searchParams.get('branchId') ?? undefined,
      hallId: url.searchParams.get('hallId') ?? undefined,
    },
  );
  return NextResponse.json({ bookings });
}

export async function POST(req: Request) {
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

  const parsed = createSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  try {
    const res = await createReservation(
      { tenantId: t.tenantId, userId: auth.ctx.userId },
      {
        ...parsed.data,
        estimatedTotalPaisa: parsed.data.estimatedTotal ? nprToPaisa(parsed.data.estimatedTotal) : 0n,
        milestones: parsed.data.milestones?.map((m) => ({
          title: m.title,
          milestoneType: m.milestoneType,
          percentBps: m.percentBps,
          amountPaisa: nprToPaisa(m.amount || '0'),
          dueDateAd: m.dueDateAd,
        })),
      },
      extractClientIp(req),
    );
    if (!res.ok) {
      return NextResponse.json(
        { error: res.message, code: res.code },
        { status: res.code === 'CONFLICT' ? 409 : res.code === 'NOT_FOUND' ? 404 : 400 },
      );
    }
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to create booking' }, { status: 400 });
  }
}
