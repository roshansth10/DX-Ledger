import { NextResponse } from 'next/server';
import {
  requireApiAuth,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { listAndRefreshNotifications, markAllNotificationsRead } from '@/modules/core/notifications';

export async function GET() {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;

  const data = await listAndRefreshNotifications({
    tenantId: t.tenantId,
    userId: auth.ctx.userId,
    venueEnabled: auth.ctx.enabledModules.has('venue_banquet'),
  });
  return NextResponse.json(data);
}

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;

  const res = await markAllNotificationsRead({ tenantId: t.tenantId, userId: auth.ctx.userId });
  return NextResponse.json(res);
}
