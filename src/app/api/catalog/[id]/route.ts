import { NextResponse } from 'next/server';
import { z } from 'zod';
import { nprToPaisa } from '@/lib/money';
import {
  extractClientIp,
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { updateCatalogItem } from '@/modules/billing/catalog';

const patchSchema = z.object({
  sku: z.string().max(40).nullable().optional(),
  name: z.string().min(1).max(160).optional(),
  category: z.string().min(1).max(80).optional(),
  itemType: z.enum(['PRODUCT', 'SERVICE', 'PACKAGE', 'ADDON']).optional(),
  unit: z.string().min(1).max(32).optional(),
  sellingPrice: z.string().optional(),
  purchaseCost: z.string().nullable().optional(),
  taxClass: z.enum(['TAXABLE_13', 'EXEMPT', 'NON_VAT']).optional(),
  description: z.string().max(500).nullable().optional(),
  isActive: z.boolean().optional(),
});

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'catalog:manage');
  if (permErr) return permErr;

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid item ID' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed' }, { status: 400 });
  }

  try {
    const sellingPricePaisa =
      parsed.data.sellingPrice !== undefined ? nprToPaisa(parsed.data.sellingPrice) : undefined;
    const purchaseCostPaisa =
      parsed.data.purchaseCost !== undefined
        ? parsed.data.purchaseCost && parsed.data.purchaseCost.trim() !== ''
          ? nprToPaisa(parsed.data.purchaseCost)
          : null
        : undefined;

    const item = await updateCatalogItem(
      { tenantId: t.tenantId, userId: auth.ctx.userId },
      id,
      {
        sku: parsed.data.sku,
        name: parsed.data.name,
        category: parsed.data.category,
        itemType: parsed.data.itemType,
        unit: parsed.data.unit,
        sellingPricePaisa,
        purchaseCostPaisa,
        taxClass: parsed.data.taxClass,
        description: parsed.data.description,
        isActive: parsed.data.isActive,
      },
      extractClientIp(req),
    );
    if (!item) return NextResponse.json({ error: 'Item not found' }, { status: 404 });
    return NextResponse.json({ item });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Update failed' },
      { status: 400 },
    );
  }
}
