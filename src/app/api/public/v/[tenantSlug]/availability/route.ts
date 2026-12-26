import { NextResponse } from 'next/server';
import { z } from 'zod';
import { extractClientIp } from '@/lib/auth/guards';
import { checkPublicRateLimit } from '@/lib/rate-limit';
import {
  checkPublicAvailability,
  resolvePublishedVenueBySlug,
} from '@/modules/venue/public-projections';

const availabilitySchema = z.object({
  dateAd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  shift: z.enum(['MORNING', 'DAY', 'EVENING', 'FULL_DAY']).default('EVENING'),
  guestCount: z.number().int().min(0).max(5000).optional(),
  preferredHallId: z.string().uuid().nullable().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ tenantSlug: string }> },
) {
  const { tenantSlug } = await context.params;
  const ip = extractClientIp(req) ?? 'unknown';
  const rl = await checkPublicRateLimit({
    scope: `pub_avail:${tenantSlug}`,
    identifier: ip,
    maxHits: 45,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many availability requests. Please wait a moment and try again.' },
      { status: 429 },
    );
  }

  const venue = await resolvePublishedVenueBySlug(tenantSlug);
  if (!venue) return NextResponse.json({ error: 'Venue not found' }, { status: 404 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
  const parsed = availabilitySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Please provide a valid date and shift.' }, { status: 400 });
  }

  try {
    const result = await checkPublicAvailability(venue, parsed.data);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to check availability.' },
      { status: 400 },
    );
  }
}
