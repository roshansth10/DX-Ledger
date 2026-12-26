import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  requireApiAuth,
  requireApiModule,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { listShifts, upsertShift } from '@/modules/venue/halls';

const schema = z.object({
  branchId: z.string().uuid(),
  code: z.string().min(1).max(30),
  label: z.string().min(1).max(80),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  spansNextDay: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});

export async function GET(req: Request) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const modErr = requireApiModule(auth.ctx, 'venue_banquet');
  if (modErr) return modErr;

  const url = new URL(req.url);
  const shifts = await listShifts(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    url.searchParams.get('branchId') ?? undefined,
  );
  return NextResponse.json({ shifts });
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

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });
  const shift = await upsertShift({ tenantId: t.tenantId, userId: auth.ctx.userId }, parsed.data);
  return NextResponse.json({ shift }, { status: 201 });
}
