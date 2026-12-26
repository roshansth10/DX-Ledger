import { NextResponse } from 'next/server';
import { z } from 'zod';
import { extractClientIp } from '@/lib/auth/guards';
import { checkPublicRateLimit } from '@/lib/rate-limit';
import {
  calculatePublicEstimate,
  resolvePublishedVenueBySlug,
} from '@/modules/venue/public-projections';

const estimateSchema = z.object({
  eventType: z.string().max(40).optional(),
  guestCount: z.number().int().min(1).max(5000),
  hallId: z.string().uuid().nullable().optional(),
  packageId: z.string().uuid(),
  packageVersionId: z.string().uuid().nullable().optional(),
  addons: z
    .array(
      z.object({
        id: z.string().uuid(),
        quantity: z.number().int().min(1).max(24).optional(),
      }),
    )
    .max(20)
    .optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ tenantSlug: string }> },
) {
  const { tenantSlug } = await context.params;
  const ip = extractClientIp(req) ?? 'unknown';
  const rl = await checkPublicRateLimit({
    scope: `pub_est:${tenantSlug}`,
    identifier: ip,
    maxHits: 60,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many estimate requests. Please wait a moment.' },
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
  const parsed = estimateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid estimator inputs.' }, { status: 400 });
  }

  try {
    // Any extra client-supplied pricing fields are stripped by Zod & ignored server-side
    const result = await calculatePublicEstimate(venue, parsed.data);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to calculate estimate.' },
      { status: 400 },
    );
  }
}
