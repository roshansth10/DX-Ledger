import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  extractClientIp,
  requireApiAuth,
  requireApiModule,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { updateInquiry } from '@/modules/venue/inquiries';

const patchSchema = z.object({
  stage: z
    .enum([
      'INQUIRY', 'SITE_VISIT', 'QUOTATION', 'QUOTED', 'NEGOTIATION',
      'ADVANCE_RECEIVED', 'CONFIRMED', 'COMPLETED', 'LOST', 'CANCELLED',
    ])
    .optional(),
  interestedHallId: z.string().uuid().nullable().optional(),
  preferredDateAd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  preferredShift: z.string().nullable().optional(),
  nextFollowUpAt: z.string().nullable().optional(),
  siteVisitAt: z.string().nullable().optional(),
  lostReason: z.string().max(400).nullable().optional(),
  notes: z.string().max(1500).nullable().optional(),
  activityNote: z.string().max(500).nullable().optional(),
});

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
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

  const { id } = await context.params;
  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

  const updated = await updateInquiry(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    id,
    parsed.data,
    extractClientIp(req),
  );
  if (!updated) return NextResponse.json({ error: 'Inquiry not found' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
