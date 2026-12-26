import { NextResponse } from 'next/server';
import {
  requireApiAuth,
  requireApiModule,
  requireApiPermission,
  requireTenantContext,
} from '@/lib/auth/guards';
import { getEventProfitabilityReport } from '@/modules/venue/profitability';

export async function GET(req: Request) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const modErr = requireApiModule(auth.ctx, 'venue_banquet');
  if (modErr) return modErr;
  const permErr = requireApiPermission(auth.ctx, 'venue:view_profitability');
  if (permErr) return permErr;

  const url = new URL(req.url);
  const report = await getEventProfitabilityReport(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    {
      dateFrom: url.searchParams.get('dateFrom') ?? undefined,
      dateTo: url.searchParams.get('dateTo') ?? undefined,
      branchId: url.searchParams.get('branchId') ?? undefined,
      hallId: url.searchParams.get('hallId') ?? undefined,
      eventType: url.searchParams.get('eventType') ?? undefined,
    },
  );
  return NextResponse.json(report);
}
