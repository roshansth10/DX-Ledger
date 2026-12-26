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
import { createPackage, listPackagesWithVersions } from '@/modules/venue/menus-packages';

const schema = z.object({
  code: z.string().min(1).max(30),
  tier: z.enum(['SILVER', 'GOLD', 'PLATINUM', 'CUSTOM']),
  name: z.string().min(1).max(160),
  description: z.string().max(1000).nullable().optional(),
  perPlatePrice: z.string().min(1),
  minGuests: z.number().int().min(1).default(50),
  includedMenuItemIds: z.array(z.string().uuid()).optional(),
  allowedSubstitutions: z.string().max(500).nullable().optional(),
  includedServices: z.array(z.string()).optional(),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: z.string().max(500).nullable().optional(),
});

export async function GET() {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const modErr = requireApiModule(auth.ctx, 'venue_banquet');
  if (modErr) return modErr;
  if (auth.ctx.role === 'KITCHEN_EVENT_STAFF') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const packages = await listPackagesWithVersions({ tenantId: t.tenantId, userId: auth.ctx.userId });
  return NextResponse.json({ packages });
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

  const pkg = await createPackage(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    { ...parsed.data, perPlatePricePaisa: nprToPaisa(parsed.data.perPlatePrice) },
    extractClientIp(req),
  );
  return NextResponse.json({ id: pkg.id }, { status: 201 });
}
