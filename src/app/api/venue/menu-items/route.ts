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
import { createMenuItem, listMenuItems } from '@/modules/venue/menus-packages';

const schema = z.object({
  name: z.string().min(1).max(160),
  category: z.enum([
    'WELCOME_DRINK', 'VEG_STARTER', 'NON_VEG_STARTER', 'MAIN_COURSE',
    'RICE_BREAD', 'SALAD', 'DESSERT', 'BEVERAGE', 'LIVE_COUNTER', 'CUSTOM',
  ]),
  description: z.string().max(500).nullable().optional(),
  isVeg: z.boolean().default(true),
  dietaryNotes: z.string().max(250).nullable().optional(),
  allergens: z.string().max(250).nullable().optional(),
  estimatedCost: z.string().optional(),
});

export async function GET() {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const modErr = requireApiModule(auth.ctx, 'venue_banquet');
  if (modErr) return modErr;

  const items = await listMenuItems({ tenantId: t.tenantId, userId: auth.ctx.userId, role: auth.ctx.role });
  return NextResponse.json({ items });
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

  const item = await createMenuItem(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    {
      ...parsed.data,
      estimatedCostPaisa: parsed.data.estimatedCost ? nprToPaisa(parsed.data.estimatedCost) : null,
    },
  );
  return NextResponse.json({ id: item.id }, { status: 201 });
}
