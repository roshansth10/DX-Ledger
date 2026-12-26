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
import { createInquiry, listInquiries } from '@/modules/venue/inquiries';

const schema = z.object({
  branchId: z.string().uuid(),
  contactName: z.string().min(1).max(160),
  phone: z.string().min(5).max(40),
  email: z.string().email().or(z.literal('')).nullable().optional(),
  eventType: z.string().min(1).max(60),
  source: z.enum(['WALK_IN', 'PHONE', 'WEBSITE', 'WHATSAPP', 'REFERRAL', 'SOCIAL']),
  preferredDateAd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  preferredShift: z.string().max(40).nullable().optional(),
  interestedHallId: z.string().uuid().nullable().optional(),
  estimatedGuests: z.number().int().min(1).nullable().optional(),
  estimatedValue: z.string().optional(),
  budgetMin: z.string().optional(),
  budgetMax: z.string().optional(),
  nextFollowUpAt: z.string().nullable().optional(),
  siteVisitAt: z.string().nullable().optional(),
  notes: z.string().max(1500).nullable().optional(),
});

export async function GET(req: Request) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const modErr = requireApiModule(auth.ctx, 'venue_banquet');
  if (modErr) return modErr;
  const permErr = requireApiPermission(auth.ctx, 'venue:manage');
  if (permErr) return permErr;

  const url = new URL(req.url);
  const inquiries = await listInquiries(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    { search: url.searchParams.get('search') ?? undefined, stage: url.searchParams.get('stage') ?? undefined },
  );
  return NextResponse.json({ inquiries });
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

  const row = await createInquiry(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    {
      ...parsed.data,
      email: parsed.data.email || null,
      estimatedValuePaisa: parsed.data.estimatedValue ? nprToPaisa(parsed.data.estimatedValue) : null,
      budgetMinPaisa: parsed.data.budgetMin ? nprToPaisa(parsed.data.budgetMin) : null,
      budgetMaxPaisa: parsed.data.budgetMax ? nprToPaisa(parsed.data.budgetMax) : null,
    },
    extractClientIp(req),
  );
  return NextResponse.json({ id: row.id }, { status: 201 });
}
