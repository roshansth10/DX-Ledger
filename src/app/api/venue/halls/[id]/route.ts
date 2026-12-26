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
import { archiveOrDeleteHall, updateHall } from '@/modules/venue/halls';

const patchSchema = z.object({
  name: z.string().min(1).max(160).optional(),
  description: z.string().max(1000).nullable().optional(),
  minCapacity: z.number().int().min(1).optional(),
  maxCapacity: z.number().int().min(1).optional(),
  baseRent: z.string().optional(),
  defaultPerPlate: z.string().optional(),
  acCharge: z.string().optional(),
  generatorCharge: z.string().optional(),
  parkingInfo: z.string().max(250).nullable().optional(),
  parkingCapacity: z.number().int().min(0).nullable().optional(),
  setupBufferMinutes: z.number().int().min(0).max(720).optional(),
  cleanupBufferMinutes: z.number().int().min(0).max(720).optional(),
  facilities: z.array(z.string()).optional(),
  isActive: z.boolean().optional(),
});

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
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
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

  const updated = await updateHall(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    id,
    {
      ...parsed.data,
      baseRentPaisa: parsed.data.baseRent !== undefined ? nprToPaisa(parsed.data.baseRent) : undefined,
      defaultPerPlatePaisa:
        parsed.data.defaultPerPlate !== undefined ? nprToPaisa(parsed.data.defaultPerPlate) : undefined,
      acChargePaisa: parsed.data.acCharge !== undefined ? nprToPaisa(parsed.data.acCharge) : undefined,
      generatorChargePaisa:
        parsed.data.generatorCharge !== undefined ? nprToPaisa(parsed.data.generatorCharge) : undefined,
    },
    extractClientIp(req),
  );
  if (!updated) return NextResponse.json({ error: 'Hall not found' }, { status: 404 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request, context: { params: Promise<{ id: string }> }) {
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
  const res = await archiveOrDeleteHall({ tenantId: t.tenantId, userId: auth.ctx.userId }, id, extractClientIp(req));
  if (!res.ok) return NextResponse.json({ error: 'Hall not found' }, { status: 404 });
  return NextResponse.json(res);
}
