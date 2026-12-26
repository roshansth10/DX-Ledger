import { NextResponse } from 'next/server';
import { requireApiAuth, requireTenantContext } from '@/lib/auth/guards';
import { loadDashboardData, type DashboardRange } from '@/modules/core/dashboard';

export async function GET(req: Request) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;

  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;

  const url = new URL(req.url);
  const rawRange = url.searchParams.get('range');
  const range: DashboardRange =
    rawRange === 'today' || rawRange === 'month' || rawRange === 'fy' ? rawRange : 'fy';

  const data = await loadDashboardData(auth.ctx, range);
  return NextResponse.json(data);
}
