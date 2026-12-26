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
import { createCatalogItem, listCatalogItems } from '@/modules/billing/catalog';

const createSchema = z.object({
  sku: z.string().max(40).nullable().optional(),
  name: z.string().min(1).max(160),
  category: z.string().min(1).max(80).default('General'),
  itemType: z.enum(['PRODUCT', 'SERVICE', 'PACKAGE', 'ADDON']).default('SERVICE'),
  unit: z.string().min(1).max(32).default('Unit'),
  sellingPrice: z.string().min(1),
  purchaseCost: z.string().nullable().optional(),
  taxClass: z.enum(['TAXABLE_13', 'EXEMPT', 'NON_VAT']).default('TAXABLE_13'),
  description: z.string().max(500).nullable().optional(),
});

export async function GET(req: Request) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'invoices:read');
  if (permErr) return permErr;

  const url = new URL(req.url);
  const items = await listCatalogItems(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    {
      search: url.searchParams.get('search') ?? undefined,
      category: url.searchParams.get('category') ?? undefined,
      includeArchived: url.searchParams.get('includeArchived') === 'true',
    },
  );
  return NextResponse.json({ items });
}

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'catalog:manage');
  if (permErr) return permErr;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  try {
    const sellingPricePaisa = nprToPaisa(parsed.data.sellingPrice);
    const purchaseCostPaisa =
      parsed.data.purchaseCost && parsed.data.purchaseCost.trim() !== ''
        ? nprToPaisa(parsed.data.purchaseCost)
        : null;
    if (sellingPricePaisa < 0n || (purchaseCostPaisa !== null && purchaseCostPaisa < 0n)) {
      return NextResponse.json({ error: 'Prices must be non-negative' }, { status: 400 });
    }
    const item = await createCatalogItem(
      { tenantId: t.tenantId, userId: auth.ctx.userId },
      { ...parsed.data, sellingPricePaisa, purchaseCostPaisa },
      extractClientIp(req),
    );
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Could not create item' },
      { status: 400 },
    );
  }
}
