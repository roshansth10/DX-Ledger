import { NextResponse } from 'next/server';
import { getPublicGallery, resolvePublishedVenueBySlug } from '@/modules/venue/public-projections';
import { GALLERY_CATEGORIES, type GalleryCategoryKey } from '@/modules/venue/website-config';

export async function GET(
  req: Request,
  context: { params: Promise<{ tenantSlug: string }> },
) {
  const { tenantSlug } = await context.params;
  const venue = await resolvePublishedVenueBySlug(tenantSlug);
  if (!venue) return NextResponse.json({ error: 'Venue not found' }, { status: 404 });

  const rawCat = new URL(req.url).searchParams.get('category')?.toUpperCase();
  const category =
    rawCat && (GALLERY_CATEGORIES as readonly string[]).includes(rawCat)
      ? (rawCat as GalleryCategoryKey)
      : undefined;

  const items = await getPublicGallery(venue, category);
  return NextResponse.json({ items });
}
