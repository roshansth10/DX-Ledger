import { NextResponse } from 'next/server';
import { z } from 'zod';
import { nprToPaisa } from '@/lib/money';
import { formatAdIso, getNepalAdParts } from '@/lib/nepali-date';
import {
  extractClientIp,
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { closeDaybookSession, getDaybookForDate, listDaybookSessions } from '@/modules/billing/daybook';

const closeSchema = z.object({
  branchId: z.string().uuid(),
  registerCode: z.string().max(30).optional(),
  businessDateAd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  openingCashOverride: z.string().optional(),
  actualClosing: z.string().min(1),
  notes: z.string().max(500).nullable().optional(),
});

export async function GET(req: Request) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'daybook:manage');
  if (permErr) return permErr;

  const url = new URL(req.url);
  const branchId = url.searchParams.get('branchId');
  const dateAd = url.searchParams.get('dateAd') ?? formatAdIso(getNepalAdParts(new Date()));
  const registerCode = url.searchParams.get('registerCode') ?? 'MAIN';

  const history = await listDaybookSessions(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    branchId ?? undefined,
  );
  if (!branchId) {
    return NextResponse.json({ summary: null, history });
  }
  const summary = await getDaybookForDate(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    { branchId, businessDateAd: dateAd, registerCode },
  );
  return NextResponse.json({ summary, history });
}

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'daybook:manage');
  if (permErr) return permErr;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = closeSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

  try {
    const res = await closeDaybookSession(
      { tenantId: t.tenantId, userId: auth.ctx.userId },
      {
        branchId: parsed.data.branchId,
        registerCode: parsed.data.registerCode,
        businessDateAd: parsed.data.businessDateAd,
        openingCashPaisaOverride: parsed.data.openingCashOverride
          ? nprToPaisa(parsed.data.openingCashOverride)
          : undefined,
        actualClosingPaisa: nprToPaisa(parsed.data.actualClosing),
        notes: parsed.data.notes,
      },
      extractClientIp(req),
    );
    if (!res.ok) {
      return NextResponse.json({ error: res.message }, { status: 409 });
    }
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to close daybook' },
      { status: 400 },
    );
  }
}
