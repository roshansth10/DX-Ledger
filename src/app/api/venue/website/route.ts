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
import { getWebsiteAdminData, updateWebsiteDraft } from '@/modules/venue/website-admin';
import { websiteConfigSchema } from '@/modules/venue/website-config';

const patchSchema = z.object({
  draftConfig: websiteConfigSchema.optional(),
  noindex: z.boolean().optional(),
  hallVisibility: z
    .array(
      z.object({
        id: z.string().uuid(),
        isPublic: z.boolean(),
        publicSlug: z.string().max(100).nullable().optional(),
        publicSummary: z.string().max(400).nullable().optional(),
        publicHighlights: z.array(z.string().max(120)).max(12).optional(),
        showBaseRentPublic: z.boolean().optional(),
      }),
    )
    .optional(),
  packageVisibility: z
    .array(
      z.object({
        id: z.string().uuid(),
        isPublic: z.boolean(),
        publicSortOrder: z.number().int().min(0).max(99).optional(),
        publicConditions: z.string().max(400).nullable().optional(),
      }),
    )
    .optional(),
  addonVisibility: z
    .array(
      z.object({
        id: z.string().uuid(),
        isPublicAddon: z.boolean(),
        publicDescription: z.string().max(400).nullable().optional(),
      }),
    )
    .optional(),
});

export async function GET() {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const modErr = requireApiModule(auth.ctx, 'venue_banquet');
  if (modErr) return modErr;
  const permErr = requireApiPermission(auth.ctx, 'venue:website_manage');
  if (permErr) return permErr;

  const data = await getWebsiteAdminData({ tenantId: t.tenantId, userId: auth.ctx.userId });
  return NextResponse.json({
    ...data,
    tenantSlug: auth.ctx.tenantSlug,
    publicWebsiteModuleEnabled: auth.ctx.enabledModules.has('public_venue_site'),
  });
}

export async function PATCH(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const modErr = requireApiModule(auth.ctx, 'venue_banquet');
  if (modErr) return modErr;
  const permErr = requireApiPermission(auth.ctx, 'venue:website_manage');
  if (permErr) return permErr;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  try {
    const res = await updateWebsiteDraft(
      { tenantId: t.tenantId, userId: auth.ctx.userId },
      parsed.data,
      extractClientIp(req),
    );
    return NextResponse.json(res);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to save draft.' },
      { status: 400 },
    );
  }
}
