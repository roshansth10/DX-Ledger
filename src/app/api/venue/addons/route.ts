import { NextResponse } from 'next/server';
import { z } from 'zod';
import { nprToPaisa } from '@/lib/money';
import {
  requireApiAuth,
  requireApiModule,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { createVenueAddon, listVenueAddons } from '@/modules/venue/menus-packages';

const schema = z.object({
  sku: z.string().max(40).nullable().optional(),
  name: z.string().min(1).max(160),
  category: z.string().min(1).max(80).default('Add-ons'),
  unit: z.string().min(1).max(40).default('Unit'),
  pricingMethod: z.enum(['FIXED', 'PER_GUEST', 'PER_PLATE', 'PER_HOUR', 'PER_QUANTITY', 'CUSTOM']),
  sellingPrice: z.string().min(1),
  purchaseCost: z.string().optional(),
  taxClass: z.enum(['TAXABLE_13', 'EXEMPT', 'NON_VAT']).default('TAXABLE_13'),
  description: z.string().max(500).nullable().optional(),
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

  const addons = await listVenueAddons({ tenantId: t.tenantId, userId: auth.ctx.userId, role: auth.ctx.role });
  return NextResponse.json({ addons });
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

  const row = await createVenueAddon(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    {
      ...parsed.data,
      sellingPricePaisa: nprToPaisa(parsed.data.sellingPrice),
      purchaseCostPaisa: parsed.data.purchaseCost ? nprToPaisa(parsed.data.purchaseCost) : null,
    },
  );
  return NextResponse.json({ id: row.id }, { status: 201 });
}
