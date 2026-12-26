import { NextResponse } from 'next/server';
import {
  requireApiAuth,
  requireApiModule,
  requireTenantContext,
} from '@/lib/auth/guards';
import { getVenueOverview } from '@/modules/venue/overview';
import { canSeeVenueFinancials } from '@/modules/venue/bookings';

export async function GET() {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const modErr = requireApiModule(auth.ctx, 'venue_banquet');
  if (modErr) return modErr;

  const data = await getVenueOverview({ tenantId: t.tenantId, userId: auth.ctx.userId });
  if (!canSeeVenueFinancials(auth.ctx.role)) {
    return NextResponse.json({
      todayAd: data.todayAd,
      hallsCount: data.hallsCount,
      todaysEventsCount: data.todaysEventsCount,
      confirmedUpcomingCount: data.confirmedUpcomingCount,
      upcomingSchedule: data.upcomingSchedule,
    });
  }
  return NextResponse.json(data);
}
