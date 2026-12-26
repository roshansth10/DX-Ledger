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
import { publishOrUnpublishWebsite } from '@/modules/venue/website-admin';

const publishSchema = z.object({
  action: z.enum(['PUBLISH', 'UNPUBLISH']),
});

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const modErr = requireApiModule(auth.ctx, 'venue_banquet');
  if (modErr) return modErr;
  const permErr = requireApiPermission(auth.ctx, 'venue:website_manage');
  if (permErr) return permErr;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = publishSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid action.' }, { status: 400 });
  }

  const res = await publishOrUnpublishWebsite(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    parsed.data.action,
    auth.ctx.tenantName ?? 'Venue',
    extractClientIp(req),
  );
  return NextResponse.json(res);
}
