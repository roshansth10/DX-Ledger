import { NextResponse } from 'next/server';
import {
  extractClientIp,
  requireApiAuth,
  requireApiModule,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { MAX_MEDIA_BYTES } from '@/lib/media-storage';
import { uploadVenueMediaAsset } from '@/modules/venue/website-admin';

export async function POST(req: Request) {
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

  if (!auth.ctx.tenantSlug) {
    return NextResponse.json({ error: 'Tenant slug unavailable' }, { status: 400 });
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: 'Expected multipart form-data upload.' }, { status: 400 });
  }

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'Image file field "file" is required.' }, { status: 400 });
  }
  if (file.size > MAX_MEDIA_BYTES) {
    return NextResponse.json({ error: 'Image must be 5 MB or smaller.' }, { status: 400 });
  }

  const buf = Buffer.from(await file.arrayBuffer());
  const result = await uploadVenueMediaAsset(
    {
      tenantId: t.tenantId,
      userId: auth.ctx.userId,
      tenantSlug: auth.ctx.tenantSlug,
    },
    buf,
    file.name,
    file.type,
    extractClientIp(req),
  );

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }
  return NextResponse.json({ asset: result.asset }, { status: 201 });
}
