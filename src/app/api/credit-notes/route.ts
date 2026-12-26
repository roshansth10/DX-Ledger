import { NextResponse } from 'next/server';
import { z } from 'zod';
import { decimalQtyToMilli, nprToPaisa } from '@/lib/money';
import {
  extractClientIp,
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { issueAdjustmentNote, listAdjustments } from '@/modules/billing/adjustments';

const createSchema = z.object({
  originalInvoiceId: z.string().uuid(),
  noteDateAd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().min(3).max(400),
  lines: z
    .array(
      z.object({
        title: z.string().min(1).max(160),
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
  const permErr = requireApiPermission(auth.ctx, 'reports:view');
  if (permErr) return permErr;

  const notes = await listAdjustments({ tenantId: t.tenantId, userId: auth.ctx.userId }, 'CREDIT');
  return NextResponse.json({ notes });
}

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'adjustments:approve');
  if (permErr) return permErr;

  const parsed = createSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed' }, { status: 400 });
  }
  try {
    const res = await issueAdjustmentNote(
      { tenantId: t.tenantId, userId: auth.ctx.userId },
      'CREDIT',
      {
        originalInvoiceId: parsed.data.originalInvoiceId,
        noteDateAd: parsed.data.noteDateAd,
        reason: parsed.data.reason,
        lines: parsed.data.lines.map((l) => ({
          title: l.title,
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
      { error: err instanceof Error ? err.message : 'Failed to issue credit note' },
      { status: 400 },
    );
  }
}
