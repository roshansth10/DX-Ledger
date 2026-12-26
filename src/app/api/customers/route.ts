import { NextResponse } from 'next/server';
import { z } from 'zod';
import { nprToPaisa } from '@/lib/money';
import { buildCsv } from '@/lib/csv';
import {
  extractClientIp,
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import { createCustomer, listCustomers } from '@/modules/billing/customers';

const createSchema = z.object({
  code: z.string().max(32).nullable().optional(),
  name: z.string().min(1).max(160),
  customerType: z.enum(['INDIVIDUAL', 'BUSINESS']).default('INDIVIDUAL'),
  panVatNumber: z.string().max(32).nullable().optional(),
  phone: z.string().max(40).nullable().optional(),
  email: z.string().email().max(160).nullable().or(z.literal('')).optional(),
  address: z.string().max(240).nullable().optional(),
  defaultPaymentTermsDays: z.coerce.number().int().min(0).max(365).default(15),
  creditLimit: z.string().optional(),
  openingBalance: z.string().optional(),
  openingBalanceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  openingBalanceNote: z.string().max(240).nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
});

export async function GET(req: Request) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'invoices:read');
  if (permErr) return permErr;

  const url = new URL(req.url);
  const customers = await listCustomers(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    {
      search: url.searchParams.get('search') ?? undefined,
      type: url.searchParams.get('type') ?? undefined,
      includeArchived: url.searchParams.get('includeArchived') === 'true',
    },
  );

  if (url.searchParams.get('format') === 'csv') {
    const csv = buildCsv(
      ['Code', 'Name', 'Type', 'PAN/VAT', 'Phone', 'Email', 'Address', 'Invoiced (NPR)', 'Allocated (NPR)', 'Advances (NPR)', 'Outstanding (NPR)'],
      customers.map((c) => [
        c.code ?? '',
        c.name,
        c.customerType,
        c.panVatNumber ?? '',
        c.phone ?? '',
        c.email ?? '',
        c.address ?? '',
        (BigInt(c.totalInvoicedPaisa) / 100n).toString(),
        (BigInt(c.totalAllocatedPaisa) / 100n).toString(),
        (BigInt(c.unallocatedAdvancesPaisa) / 100n).toString(),
        (BigInt(c.outstandingBalancePaisa) / 100n).toString(),
      ]),
    );
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="customers.csv"',
      },
    });
  }

  return NextResponse.json({ customers });
}

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'customers:manage');
  if (permErr) return permErr;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  try {
    const creditLimitPaisa =
      parsed.data.creditLimit && parsed.data.creditLimit.trim() !== ''
        ? nprToPaisa(parsed.data.creditLimit)
        : 0n;
    const openingBalancePaisa =
      parsed.data.openingBalance && parsed.data.openingBalance.trim() !== ''
        ? nprToPaisa(parsed.data.openingBalance)
        : 0n;

    const customer = await createCustomer(
      { tenantId: t.tenantId, userId: auth.ctx.userId },
      {
        ...parsed.data,
        email: parsed.data.email || null,
        creditLimitPaisa,
        openingBalancePaisa,
      },
      extractClientIp(req),
    );
    return NextResponse.json({ customer }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Could not create customer' },
      { status: 400 },
    );
  }
}
