import { NextResponse } from 'next/server';
import { z } from 'zod';
import { nprToPaisa } from '@/lib/money';
import {
  extractClientIp,
  requireApiAuth,
  requireApiModule,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { createHall, listHalls } from '@/modules/venue/halls';

const hallSchema = z.object({
  branchId: z.string().uuid(),
  code: z.string().min(1).max(30),
  name: z.string().min(1).max(160),
  description: z.string().max(1000).nullable().optional(),
  minCapacity: z.number().int().min(1),
  maxCapacity: z.number().int().min(1),
  seatingCapacity: z.number().int().min(1).nullable().optional(),
  floatingCapacity: z.number().int().min(1).nullable().optional(),
  baseRent: z.string().default('0'),
  minBookingCharge: z.string().optional(),
  defaultPerPlate: z.string().default('0'),
  acCharge: z.string().optional(),
  generatorCharge: z.string().optional(),
  parkingInfo: z.string().max(250).nullable().optional(),
  parkingCapacity: z.number().int().min(0).nullable().optional(),
  facilities: z.array(z.string()).optional(),
  setupBufferMinutes: z.number().int().min(0).max(720).optional(),
  cleanupBufferMinutes: z.number().int().min(0).max(720).optional(),
  supportedShifts: z.array(z.string()).optional(),
});

export async function GET(req: Request) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const modErr = requireApiModule(auth.ctx, 'venue_banquet');
  if (modErr) return modErr;

  const url = new URL(req.url);
  const halls = await listHalls(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    {
      branchId: url.searchParams.get('branchId') ?? undefined,
      includeArchived: url.searchParams.get('includeArchived') === 'true',
    },
  );
  // Strip pricing for kitchen staff
  if (auth.ctx.role === 'KITCHEN_EVENT_STAFF') {
    return NextResponse.json({
      halls: halls.map((h) => ({
        id: h.id,
        branchId: h.branchId,
        branchName: h.branchName,
        code: h.code,
        name: h.name,
        minCapacity: h.minCapacity,
        maxCapacity: h.maxCapacity,
        supportedShifts: h.supportedShifts,
        facilities: h.facilities,
        isActive: h.isActive,
      })),
    });
  }
  return NextResponse.json({ halls });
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

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = hallSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  try {
    const hall = await createHall(
      { tenantId: t.tenantId, userId: auth.ctx.userId },
      {
        ...parsed.data,
        baseRentPaisa: nprToPaisa(parsed.data.baseRent || '0'),
        minBookingChargePaisa: parsed.data.minBookingCharge ? nprToPaisa(parsed.data.minBookingCharge) : 0n,
        defaultPerPlatePaisa: nprToPaisa(parsed.data.defaultPerPlate || '0'),
        acChargePaisa: parsed.data.acCharge ? nprToPaisa(parsed.data.acCharge) : 0n,
        generatorChargePaisa: parsed.data.generatorCharge ? nprToPaisa(parsed.data.generatorCharge) : 0n,
      },
      extractClientIp(req),
    );
    return NextResponse.json({ id: hall.id, code: hall.code }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to create hall' }, { status: 400 });
  }
}
