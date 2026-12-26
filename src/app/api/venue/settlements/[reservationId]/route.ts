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
import { finalizeEventSettlement, getSettlementWorkspace } from '@/modules/venue/settlement';

const finalizeSchema = z.object({
  agreedBase: z.string().min(1),
  minGuaranteeGuests: z.number().int().min(0),
  actualGuests: z.number().int().min(0),
  perPlateRate: z.string().min(1),
  extraCharges: z
    .array(
      z.object({
        label: z.string().min(1),
        amount: z.string().min(1),
        category: z.enum(['EXTRA_BEVERAGE', 'OVERTIME', 'GENERATOR', 'DAMAGE', 'DECORATION', 'SERVICE', 'OTHER']),
      }),
    )
    .default([]),
  approvedDiscount: z.string().default('0'),
  idempotencyKey: z.string().min(8).max(120),
  notes: z.string().max(1000).nullable().optional(),
});

export async function GET(_req: Request, context: { params: Promise<{ reservationId: string }> }) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const modErr = requireApiModule(auth.ctx, 'venue_banquet');
  if (modErr) return modErr;
  const permErr = requireApiPermission(auth.ctx, 'venue:manage');
  if (permErr) return permErr;

  const { reservationId } = await context.params;
  const data = await getSettlementWorkspace({ tenantId: t.tenantId, userId: auth.ctx.userId }, reservationId);
  if (!data) return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
  return NextResponse.json(data);
}

export async function POST(req: Request, context: { params: Promise<{ reservationId: string }> }) {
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

  const { reservationId } = await context.params;
  const parsed = finalizeSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

  try {
    const res = await finalizeEventSettlement(
      { tenantId: t.tenantId, userId: auth.ctx.userId },
      reservationId,
      {
        agreedBasePaisa: nprToPaisa(parsed.data.agreedBase),
        minGuaranteeGuests: parsed.data.minGuaranteeGuests,
        actualGuests: parsed.data.actualGuests,
        perPlateRatePaisa: nprToPaisa(parsed.data.perPlateRate),
        extraCharges: parsed.data.extraCharges.map((c) => ({
          label: c.label,
          amountPaisa: nprToPaisa(c.amount).toString(),
          category: c.category,
        })),
        approvedDiscountPaisa: nprToPaisa(parsed.data.approvedDiscount || '0'),
        idempotencyKey: parsed.data.idempotencyKey,
        notes: parsed.data.notes,
      },
      extractClientIp(req),
    );
    return NextResponse.json(res);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Settlement failed' }, { status: 400 });
  }
}
