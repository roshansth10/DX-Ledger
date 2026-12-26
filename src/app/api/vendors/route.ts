import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  extractClientIp,
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { createVendor, listVendors } from '@/modules/billing/vendors';

const createVendorSchema = z.object({
  code: z.string().max(40).nullable().optional(),
  name: z.string().min(1).max(200),
  contactPerson: z.string().max(150).nullable().optional(),
  phone: z.string().max(50).nullable().optional(),
  email: z.string().email().or(z.literal('')).nullable().optional(),
  address: z.string().max(300).nullable().optional(),
  panVatNumber: z.string().max(40).nullable().optional(),
  paymentTermsDays: z.number().int().min(0).max(365).optional(),
  notes: z.string().max(1000).nullable().optional(),
});

export async function GET(req: Request) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'purchases:manage');
  if (permErr) return permErr;

  const url = new URL(req.url);
  const vendors = await listVendors(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    {
      search: url.searchParams.get('search') ?? undefined,
      includeArchived: url.searchParams.get('includeArchived') === 'true',
    },
  );
  return NextResponse.json({ vendors });
}

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'purchases:manage');
  if (permErr) return permErr;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = createVendorSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const vendor = await createVendor(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    { ...parsed.data, email: parsed.data.email || null },
    extractClientIp(req),
  );
  return NextResponse.json({ vendor }, { status: 201 });
}
