import { NextResponse } from 'next/server';
import { z } from 'zod';
import { extractClientIp } from '@/lib/auth/guards';
import { checkPublicRateLimit } from '@/lib/rate-limit';
import {
  resolvePublishedVenueBySlug,
  submitPublicVenueInquiry,
} from '@/modules/venue/public-projections';

const inquirySchema = z.object({
  contactName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(24),
  email: z.string().trim().email().max(160).optional().or(z.literal('')).nullable(),
  preferredContactMethod: z.enum(['PHONE', 'WHATSAPP', 'EMAIL']).optional().default('PHONE'),
  eventType: z.string().trim().min(2).max(40),
  preferredDateAd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')).nullable(),
  preferredShift: z.enum(['MORNING', 'DAY', 'EVENING', 'FULL_DAY']).optional().nullable(),
  interestedHallId: z.string().uuid().optional().nullable(),
  estimatedGuests: z.number().int().min(1).max(5000).optional().nullable(),
  budgetNote: z.string().trim().max(120).optional().nullable(),
  selectedPackageId: z.string().uuid().optional().nullable(),
  selectedPackageVersionId: z.string().uuid().optional().nullable(),
  selectedAddons: z
    .array(
      z.object({
        id: z.string().uuid(),
        quantity: z.number().int().min(1).max(24).optional(),
      }),
    )
    .max(20)
    .optional(),
  notes: z.string().trim().max(1200).optional().nullable(),
  privacyAccepted: z.literal(true),
  idempotencyKey: z.string().trim().max(80).optional().nullable(),
  websiteHoneypot: z.string().max(200).optional().nullable(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ tenantSlug: string }> },
) {
  const { tenantSlug } = await context.params;
  const ip = extractClientIp(req) ?? 'unknown';

  const rl = await checkPublicRateLimit({
    scope: `pub_inq:${tenantSlug}`,
    identifier: ip,
    maxHits: 8,
    windowSeconds: 600,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many inquiries submitted recently. Please try again later.' },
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
  const parsed = inquirySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Please complete all required fields and acknowledge the privacy notice.' },
      { status: 400 },
    );
  }

  try {
    const result = await submitPublicVenueInquiry(
      venue,
      {
        ...parsed.data,
        email: parsed.data.email || null,
        preferredDateAd: parsed.data.preferredDateAd || null,
      },
      { ipAddress: ip === 'unknown' ? null : ip },
    );
    return NextResponse.json(result, { status: result.deduplicated ? 200 : 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to submit inquiry.' },
      { status: 400 },
    );
  }
}
