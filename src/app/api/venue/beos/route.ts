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
import { createOrReviseBeo, listBeos } from '@/modules/venue/beos';

const schema = z.object({
  reservationId: z.string().uuid(),
  guaranteedGuests: z.number().int().min(0),
  bufferGuests: z.number().int().min(0).default(0),
  vegCount: z.number().int().min(0).default(0),
  nonVegCount: z.number().int().min(0).default(0),
  menuSections: z.array(z.record(z.string(), z.unknown())).optional(),
  foodPrepNotes: z.string().max(1500).nullable().optional(),
  dietaryNotes: z.string().max(1000).nullable().optional(),
  decorationNotes: z.string().max(1500).nullable().optional(),
  seatingArrangement: z.string().max(500).nullable().optional(),
  serviceTimings: z.array(z.record(z.string(), z.unknown())).optional(),
  floorNotes: z.string().max(1500).nullable().optional(),
  managementNotes: z.string().max(1500).nullable().optional(),
  operationalChecklist: z.array(z.object({ label: z.string(), department: z.string(), done: z.boolean() })).optional(),
  specialRequirements: z.string().max(1500).nullable().optional(),
});

export async function GET(req: Request) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const modErr = requireApiModule(auth.ctx, 'venue_banquet');
  if (modErr) return modErr;

  const url = new URL(req.url);
  const beos = await listBeos(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    url.searchParams.get('reservationId') ?? undefined,
  );
  return NextResponse.json({ beos });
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
  const permErr = requireApiPermission(auth.ctx, 'venue:manage');
  if (permErr) return permErr;

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

  const beo = await createOrReviseBeo(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    parsed.data,
    extractClientIp(req),
  );
  return NextResponse.json({ id: beo.id, beoNumber: beo.beoNumber, versionNo: beo.versionNo }, { status: 201 });
}
