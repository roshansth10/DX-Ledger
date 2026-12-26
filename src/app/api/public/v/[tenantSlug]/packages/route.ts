import { NextResponse } from 'next/server';
import {
  getPublicAddons,
  getPublicPackages,
  resolvePublishedVenueBySlug,
} from '@/modules/venue/public-projections';

export async function GET(
  _req: Request,
  context: { params: Promise<{ tenantSlug: string }> },
) {
  const { tenantSlug } = await context.params;
  const venue = await resolvePublishedVenueBySlug(tenantSlug);
  if (!venue) return NextResponse.json({ error: 'Venue not found' }, { status: 404 });
  const [packages, addons] = await Promise.all([
    getPublicPackages(venue),
    getPublicAddons(venue),
  ]);
  return NextResponse.json({
    packages,
    addons,
    taxDisclosureNote: venue.config.inquirySettings.taxDisclosureNote,
  });
}
