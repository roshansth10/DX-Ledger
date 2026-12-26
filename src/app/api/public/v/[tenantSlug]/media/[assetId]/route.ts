import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { withPublicTenantTx } from '@/db';
import { venueMediaAssets } from '@/db/schema';
import { readTenantMediaFile } from '@/lib/media-storage';
import { resolvePublishedVenueBySlug } from '@/modules/venue/public-projections';

export async function GET(
  _req: Request,
  context: { params: Promise<{ tenantSlug: string; assetId: string }> },
) {
  const { tenantSlug, assetId } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(assetId)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const venue = await resolvePublishedVenueBySlug(tenantSlug);
  if (!venue) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const asset = await withPublicTenantTx(venue.tenantId, async (tx) => {
    const [row] = await tx
      .select()
      .from(venueMediaAssets)
      .where(
        and(
          eq(venueMediaAssets.id, assetId),
          eq(venueMediaAssets.tenantId, venue.tenantId),
          eq(venueMediaAssets.isPublic, true),
        ),
      )
      .limit(1);
    return row ?? null;
  });

  if (!asset) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const bytes = await readTenantMediaFile(asset.storageKey);
  if (!bytes) return NextResponse.json({ error: 'File unavailable' }, { status: 404 });

  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      'Content-Type': asset.mimeType,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=86400, immutable',
    },
  });
}
