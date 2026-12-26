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
import {
  createGalleryItem,
  deleteGalleryItem,
  getWebsiteAdminData,
  updateGalleryItem,
} from '@/modules/venue/website-admin';
import { GALLERY_CATEGORIES } from '@/modules/venue/website-config';

const createSchema = z.object({
  category: z.enum(GALLERY_CATEGORIES),
  title: z.string().trim().min(2).max(120),
  caption: z.string().trim().max(300).nullable().optional(),
  altText: z.string().trim().min(2).max(200),
  imageUrl: z.string().trim().min(1).max(500),
  sortOrder: z.number().int().min(0).max(999).optional(),
  isPublished: z.boolean().optional(),
  isFeatured: z.boolean().optional(),
});

const patchSchema = z.object({
  id: z.string().uuid(),
  category: z.enum(GALLERY_CATEGORIES).optional(),
  title: z.string().trim().min(2).max(120).optional(),
  caption: z.string().trim().max(300).nullable().optional(),
  altText: z.string().trim().min(2).max(200).optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
  isPublished: z.boolean().optional(),
  isFeatured: z.boolean().optional(),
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
  return NextResponse.json({ items: data.gallery });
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
  const permErr = requireApiPermission(auth.ctx, 'venue:website_manage');
  if (permErr) return permErr;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid gallery item.' }, { status: 400 });
  }

  try {
    const item = await createGalleryItem(
      { tenantId: t.tenantId, userId: auth.ctx.userId },
      parsed.data,
      extractClientIp(req),
    );
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to add gallery item.' },
      { status: 400 },
    );
  }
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
    return NextResponse.json({ error: 'Invalid gallery update.' }, { status: 400 });
  }

  const { id, ...patch } = parsed.data;
  const updated = await updateGalleryItem({ tenantId: t.tenantId, userId: auth.ctx.userId }, id, patch);
  if (!updated) return NextResponse.json({ error: 'Gallery item not found' }, { status: 404 });
  return NextResponse.json({ item: updated });
}

export async function DELETE(req: Request) {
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

  const id = new URL(req.url).searchParams.get('id');
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: 'Valid gallery item id required' }, { status: 400 });
  }
  const ok = await deleteGalleryItem({ tenantId: t.tenantId, userId: auth.ctx.userId }, id);
  if (!ok) return NextResponse.json({ error: 'Gallery item not found' }, { status: 404 });
  return NextResponse.json({ deleted: true });
}
