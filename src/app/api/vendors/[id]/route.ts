import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  extractClientIp,
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { archiveOrDeleteVendor, getVendorDetail, updateVendor } from '@/modules/billing/vendors';

const updateVendorSchema = z.object({
  code: z.string().max(40).nullable().optional(),
  name: z.string().min(1).max(200).optional(),
  contactPerson: z.string().max(150).nullable().optional(),
  phone: z.string().max(50).nullable().optional(),
  email: z.string().email().or(z.literal('')).nullable().optional(),
  address: z.string().max(300).nullable().optional(),
  panVatNumber: z.string().max(40).nullable().optional(),
  paymentTermsDays: z.number().int().min(0).max(365).optional(),
  notes: z.string().max(1000).nullable().optional(),
  isActive: z.boolean().optional(),
});

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'purchases:manage');
  if (permErr) return permErr;

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });

  const detail = await getVendorDetail({ tenantId: t.tenantId, userId: auth.ctx.userId }, id);
  if (!detail) return NextResponse.json({ error: 'Vendor not found' }, { status: 404 });
  return NextResponse.json(detail);
}

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'purchases:manage');
  if (permErr) return permErr;

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = updateVendorSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

  const vendor = await updateVendor(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    id,
    { ...parsed.data, email: parsed.data.email === '' ? null : parsed.data.email },
    extractClientIp(req),
  );
  if (!vendor) return NextResponse.json({ error: 'Vendor not found' }, { status: 404 });
  return NextResponse.json({ vendor });
}

export async function DELETE(req: Request, context: { params: Promise<{ id: string }> }) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'purchases:manage');
  if (permErr) return permErr;

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });

  const res = await archiveOrDeleteVendor(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    id,
    extractClientIp(req),
  );
  if (!res.ok) return NextResponse.json({ error: 'Vendor not found' }, { status: 404 });
  return NextResponse.json(res);
}
