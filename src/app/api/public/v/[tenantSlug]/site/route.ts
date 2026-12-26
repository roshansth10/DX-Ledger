import { NextResponse } from 'next/server';
import {
  getPublicVenueOverview,
  resolvePublishedVenueBySlug,
} from '@/modules/venue/public-projections';

export async function GET(
  _req: Request,
  context: { params: Promise<{ tenantSlug: string }> },
) {
  const { tenantSlug } = await context.params;
  const venue = await resolvePublishedVenueBySlug(tenantSlug);
  if (!venue) {
    return NextResponse.json({ error: 'Venue not found' }, { status: 404 });
  }
  const overview = await getPublicVenueOverview(venue);
  return NextResponse.json({
    slug: venue.tenantSlug,
    brandName: venue.config.brandName,
    tagline: venue.config.tagline,
    isDemoShowcase: venue.config.isDemoShowcase,
    demoNotice: venue.config.demoNotice,
    theme: venue.config.theme,
    hero: venue.config.hero,
    contact: venue.config.contact,
    inquirySettings: venue.config.inquirySettings,
    halls: overview.halls,
    packages: overview.packages,
    addons: overview.addons,
    featuredGallery: overview.featuredGallery,
  });
}
