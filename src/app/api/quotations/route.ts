import { NextResponse } from 'next/server';
import { z } from 'zod';
import { decimalQtyToMilli, nprToPaisa, percentToBps } from '@/lib/money';
import {
  extractClientIp,
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { createQuotation, listQuotations } from '@/modules/billing/quotations';

const createSchema = z.object({
  customerId: z.string().uuid(),
  branchId: z.string().uuid(),
  quoteDateAd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  validUntilAd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  invoiceDiscountType: z.enum(['FIXED', 'PERCENT']).default('FIXED'),
  invoiceDiscountValue: z.string().default('0'),
  terms: z.string().max(400).nullable().optional(),
  notes: z.string().max(600).nullable().optional(),
  lines: z
    .array(
      z.object({
        catalogItemId: z.string().uuid().nullable().optional(),
        title: z.string().min(1).max(160),
        description: z.string().max(400).nullable().optional(),
        unit: z.string().default('Unit'),
        quantity: z.string().min(1),
        rate: z.string().min(1),
        taxClass: z.enum(['TAXABLE_13', 'EXEMPT', 'NON_VAT']).default('TAXABLE_13'),
      }),
    )
    .min(1),
});

export async function GET() {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'quotations:manage');
  if (permErr) return permErr;

  const quotations = await listQuotations({ tenantId: t.tenantId, userId: auth.ctx.userId });
  return NextResponse.json({ quotations });
}

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'quotations:manage');
  if (permErr) return permErr;

  const parsed = createSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed' }, { status: 400 });
  }
  try {
    const d = parsed.data;
    const discVal =
      d.invoiceDiscountType === 'PERCENT'
        ? percentToBps(d.invoiceDiscountValue || '0')
        : nprToPaisa(d.invoiceDiscountValue || '0');
    const res = await createQuotation(
      { tenantId: t.tenantId, userId: auth.ctx.userId },
      {
        customerId: d.customerId,
        branchId: d.branchId,
        quoteDateAd: d.quoteDateAd,
        validUntilAd: d.validUntilAd,
        invoiceDiscountType: d.invoiceDiscountType,
        invoiceDiscountValue: discVal,
        terms: d.terms,
        notes: d.notes,
        lines: d.lines.map((l) => ({
          catalogItemId: l.catalogItemId,
          title: l.title,
          description: l.description,
          unit: l.unit,
          quantityMilli: decimalQtyToMilli(l.quantity),
          ratePaisa: nprToPaisa(l.rate),
          taxClass: l.taxClass,
        })),
        ipAddress: extractClientIp(req),
      },
    );
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to create quotation' },
      { status: 400 },
    );
  }
}
