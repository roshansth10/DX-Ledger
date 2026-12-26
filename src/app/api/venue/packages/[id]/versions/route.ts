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
import { createPackageVersion } from '@/modules/venue/menus-packages';

const schema = z.object({
  perPlatePrice: z.string().min(1),
  minGuests: z.number().int().min(1).default(50),
  includedMenuItemIds: z.array(z.string().uuid()).optional(),
  allowedSubstitutions: z.string().max(500).nullable().optional(),
  includedServices: z.array(z.string()).optional(),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: z.string().max(500).nullable().optional(),
});

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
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
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

  const ver = await createPackageVersion(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    id,
    { ...parsed.data, perPlatePricePaisa: nprToPaisa(parsed.data.perPlatePrice) },
    extractClientIp(req),
  );
  if (!ver) return NextResponse.json({ error: 'Package not found' }, { status: 404 });
  return NextResponse.json({ id: ver.id, versionNo: ver.versionNo }, { status: 201 });
}
