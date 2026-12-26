import { NextResponse } from 'next/server';
import {
  requireApiAuth,
  requireApiModule,
  requireTenantContext,
} from '@/lib/auth/guards';
import { listCalendarBookings } from '@/modules/venue/bookings';
import { listLaganDates } from '@/modules/venue/availability';

export async function GET(req: Request) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const modErr = requireApiModule(auth.ctx, 'venue_banquet');
  if (modErr) return modErr;

  const url = new URL(req.url);
  const dateFrom = url.searchParams.get('dateFrom') ?? undefined;
  const dateTo = url.searchParams.get('dateTo') ?? undefined;
  const branchId = url.searchParams.get('branchId') ?? undefined;
  const hallId = url.searchParams.get('hallId') ?? undefined;

  const [bookings, laganDates] = await Promise.all([
    listCalendarBookings(
      { tenantId: t.tenantId, userId: auth.ctx.userId, role: auth.ctx.role },
      { dateFrom, dateTo, branchId, hallId },
    ),
    listLaganDates({ tenantId: t.tenantId, userId: auth.ctx.userId }, { dateFrom, dateTo }),
  ]);

  return NextResponse.json({ bookings, laganDates });
}
