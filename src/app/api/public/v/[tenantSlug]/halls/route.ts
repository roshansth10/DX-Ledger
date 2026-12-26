import { NextResponse } from 'next/server';
import { getPublicHalls, resolvePublishedVenueBySlug } from '@/modules/venue/public-projections';

export async function GET(
  _req: Request,
  context: { params: Promise<{ tenantSlug: string }> },
) {
  const { tenantSlug } = await context.params;
  const venue = await resolvePublishedVenueBySlug(tenantSlug);
  if (!venue) return NextResponse.json({ error: 'Venue not found' }, { status: 404 });
  const halls = await getPublicHalls(venue);
  return NextResponse.json({ halls });
}
