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
import { deleteDraftInvoice, getInvoiceDetail, updateDraftInvoice } from '@/modules/billing/invoices';

const lineSchema = z.object({
  catalogItemId: z.string().uuid().nullable().optional(),
  title: z.string().min(1).max(160),
  description: z.string().max(400).nullable().optional(),
  unit: z.string().min(1).max(32).default('Unit'),
  quantity: z.string().min(1),
  rate: z.string().min(1),
  lineDiscountType: z.enum(['FIXED', 'PERCENT']).default('FIXED'),
  lineDiscountValue: z.string().default('0'),
  taxClass: z.enum(['TAXABLE_13', 'EXEMPT', 'NON_VAT']).default('TAXABLE_13'),
});

const patchSchema = z.object({
  customerId: z.string().uuid(),
  branchId: z.string().uuid(),
  invoiceType: z.enum(['TAX_INVOICE', 'PAN_BILL', 'ABBREVIATED']).default('TAX_INVOICE'),
  pricingMode: z.enum(['TAX_EXCLUSIVE', 'TAX_INCLUSIVE']).default('TAX_EXCLUSIVE'),
  taxPointMode: z
    .enum(['FULL_AT_INVOICE', 'VAT_ON_ADVANCE_ALREADY_ACCOUNTED', 'EXEMPT', 'PAN_NON_VAT'])
    .default('FULL_AT_INVOICE'),
  invoiceDateAd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueDateAd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  paymentTerms: z.string().max(120).nullable().optional(),
  referenceCode: z.string().max(80).nullable().optional(),
  reservationId: z.string().uuid().nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
  invoiceDiscountType: z.enum(['FIXED', 'PERCENT']).default('FIXED'),
  invoiceDiscountValue: z.string().default('0'),
  priorTaxedAdvanceBase: z.string().optional(),
  priorTaxedAdvanceVat: z.string().optional(),
  lines: z.array(lineSchema).min(1),
});

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'invoices:read');
  if (permErr) return permErr;

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid invoice ID' }, { status: 400 });
  }
  const detail = await getInvoiceDetail({ tenantId: t.tenantId, userId: auth.ctx.userId }, id);
  if (!detail) return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
  return NextResponse.json(detail);
}

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'invoices:create');
  if (permErr) return permErr;

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid invoice ID' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  try {
    const d = parsed.data;
    const invDiscVal =
      d.invoiceDiscountType === 'PERCENT'
        ? percentToBps(d.invoiceDiscountValue || '0')
        : nprToPaisa(d.invoiceDiscountValue || '0');

    const res = await updateDraftInvoice(
      { tenantId: t.tenantId, userId: auth.ctx.userId },
      id,
      {
        customerId: d.customerId,
        branchId: d.branchId,
        invoiceType: d.invoiceType,
        pricingMode: d.pricingMode,
        taxPointMode: d.taxPointMode,
        invoiceDateAd: d.invoiceDateAd,
        dueDateAd: d.dueDateAd,
        paymentTerms: d.paymentTerms,
        referenceCode: d.referenceCode,
        reservationId: d.reservationId,
        notes: d.notes,
        invoiceDiscountType: d.invoiceDiscountType,
        invoiceDiscountValue: invDiscVal,
        priorTaxedAdvanceBasePaisa: d.priorTaxedAdvanceBase ? nprToPaisa(d.priorTaxedAdvanceBase) : 0n,
        priorTaxedAdvanceVatPaisa: d.priorTaxedAdvanceVat ? nprToPaisa(d.priorTaxedAdvanceVat) : 0n,
        lines: d.lines.map((l) => ({
          catalogItemId: l.catalogItemId,
          title: l.title,
          description: l.description,
          unit: l.unit,
          quantityMilli: decimalQtyToMilli(l.quantity),
          ratePaisa: nprToPaisa(l.rate),
          lineDiscountType: l.lineDiscountType,
          lineDiscountValue:
            l.lineDiscountType === 'PERCENT'
              ? percentToBps(l.lineDiscountValue || '0')
              : nprToPaisa(l.lineDiscountValue || '0'),
          taxClass: l.taxClass,
        })),
      },
      extractClientIp(req),
    );
    if ('error' in res) {
      if (res.error === 'NOT_FOUND') return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
      return NextResponse.json(
        { error: 'Issued invoices are immutable and cannot be edited. Issue a credit or debit note.' },
        { status: 409 },
      );
    }
    return NextResponse.json(res);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Update failed' },
      { status: 400 },
    );
  }
}

export async function DELETE(req: Request, context: { params: Promise<{ id: string }> }) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'invoices:create');
  if (permErr) return permErr;

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid invoice ID' }, { status: 400 });
  }

  const res = await deleteDraftInvoice(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    id,
    extractClientIp(req),
  );
  if (res.error === 'NOT_FOUND') return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
  if (res.error === 'IMMUTABLE') {
    return NextResponse.json(
      { error: 'Issued invoices cannot be deleted. Issue a credit note to reverse.' },
      { status: 409 },
    );
  }
  return NextResponse.json({ ok: true });
}
