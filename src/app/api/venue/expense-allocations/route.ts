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
import { allocateExpenseAcrossEvents } from '@/modules/venue/profitability';

const schema = z.object({
  expenseId: z.string().uuid(),
  allocations: z.array(
    z.object({
      reservationId: z.string().uuid(),
      amount: z.string().min(1),
      costBucket: z.enum(['FOOD', 'DECORATION', 'STAFFING', 'OTHER']),
      notes: z.string().max(300).optional(),
    }),
  ),
});

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const modErr = requireApiModule(auth.ctx, 'venue_banquet');
  if (modErr) return modErr;
  const permErr = requireApiPermission(auth.ctx, 'venue:view_profitability');
  if (permErr) return permErr;

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

  try {
    const res = await allocateExpenseAcrossEvents(
      { tenantId: t.tenantId, userId: auth.ctx.userId },
      parsed.data.expenseId,
      parsed.data.allocations.map((a) => ({
        reservationId: a.reservationId,
        allocatedPaisa: nprToPaisa(a.amount),
        costBucket: a.costBucket,
        notes: a.notes,
      })),
      extractClientIp(req),
    );
    return NextResponse.json(res);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Allocation failed' }, { status: 400 });
  }
}
