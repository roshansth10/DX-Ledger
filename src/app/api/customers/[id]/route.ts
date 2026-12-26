import { NextResponse } from 'next/server';
import { z } from 'zod';
import { nprToPaisa } from '@/lib/money';
import {
  extractClientIp,
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { deleteCustomerIfUnused, getCustomerDetail, updateCustomer } from '@/modules/billing/customers';

const patchSchema = z.object({
  code: z.string().max(32).nullable().optional(),
  name: z.string().min(1).max(160).optional(),
  customerType: z.enum(['INDIVIDUAL', 'BUSINESS']).optional(),
  panVatNumber: z.string().max(32).nullable().optional(),
  phone: z.string().max(40).nullable().optional(),
  email: z.string().email().max(160).nullable().or(z.literal('')).optional(),
  address: z.string().max(240).nullable().optional(),
  defaultPaymentTermsDays: z.coerce.number().int().min(0).max(365).optional(),
  creditLimit: z.string().optional(),
  notes: z.string().max(500).nullable().optional(),
  isActive: z.boolean().optional(),
});

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'invoices:read');
  if (permErr) return permErr;

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid customer ID' }, { status: 400 });
  }
  const detail = await getCustomerDetail({ tenantId: t.tenantId, userId: auth.ctx.userId }, id);
  if (!detail) return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
  return NextResponse.json(detail);
}

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'customers:manage');
  if (permErr) return permErr;

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid customer ID' }, { status: 400 });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed' }, { status: 400 });
  }

  try {
    const creditLimitPaisa =
      parsed.data.creditLimit !== undefined ? nprToPaisa(parsed.data.creditLimit) : undefined;
    const customer = await updateCustomer(
      { tenantId: t.tenantId, userId: auth.ctx.userId },
      id,
      {
        code: parsed.data.code,
        name: parsed.data.name,
        customerType: parsed.data.customerType,
        panVatNumber: parsed.data.panVatNumber,
        phone: parsed.data.phone,
        email: parsed.data.email === '' ? null : parsed.data.email,
        address: parsed.data.address,
        defaultPaymentTermsDays: parsed.data.defaultPaymentTermsDays,
        creditLimitPaisa,
        notes: parsed.data.notes,
        isActive: parsed.data.isActive,
      },
      extractClientIp(req),
    );
    if (!customer) return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
    return NextResponse.json({ customer });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Update failed' },
      { status: 400 },
    );
  }
}

export async function DELETE(req: Request, context: { params: Promise<{ id: string }> }) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'customers:manage');
  if (permErr) return permErr;

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid customer ID' }, { status: 400 });
  }

  const res = await deleteCustomerIfUnused(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    id,
    extractClientIp(req),
  );
  if (res.conflict) {
    return NextResponse.json({ error: res.error }, { status: 409 });
  }
  if (!res.deleted) {
    return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
