import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { withTenantTx } from '@/db';
import { tenantModules, tenants } from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';
import {
  extractClientIp,
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';

const updateSchema = z.object({
  displayName: z.string().min(2).max(120),
  legalName: z.string().min(2).max(180),
  panNumber: z.string().max(32).nullable().optional(),
  vatRegistered: z.boolean(),
  address: z.string().max(240).nullable().optional(),
  phone: z.string().max(40).nullable().optional(),
  email: z.string().email().max(180).nullable().or(z.literal('')).optional(),
  website: z.string().max(180).nullable().optional(),
  numberFormat: z.enum(['SOUTH_ASIA', 'INTERNATIONAL']),
  advanceTaxPolicy: z.enum(['NON_TAXABLE_DEPOSIT', 'TAX_INVOICE_ON_ADVANCE']),
});

export async function GET() {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'settings:manage');
  if (permErr) return permErr;

  const data = await withTenantTx({ tenantId: t.tenantId, userId: auth.ctx.userId }, async (tx) => {
    const [tenant] = await tx
      .select()
      .from(tenants)
      .where(eq(tenants.id, t.tenantId))
      .limit(1);
    const modules = await tx
      .select({ moduleKey: tenantModules.moduleKey, isEnabled: tenantModules.isEnabled })
      .from(tenantModules)
      .where(eq(tenantModules.tenantId, t.tenantId));
    return { tenant, modules };
  });

  return NextResponse.json(data);
}

export async function PATCH(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'settings:manage');
  if (permErr) return permErr;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const ip = extractClientIp(req);
  const updated = await withTenantTx({ tenantId: t.tenantId, userId: auth.ctx.userId }, async (tx) => {
    const [row] = await tx
      .update(tenants)
      .set({
        displayName: parsed.data.displayName.trim(),
        legalName: parsed.data.legalName.trim(),
        panNumber: parsed.data.panNumber?.trim() || null,
        vatRegistered: parsed.data.vatRegistered,
        address: parsed.data.address?.trim() || null,
        phone: parsed.data.phone?.trim() || null,
        email: parsed.data.email?.trim() || null,
        website: parsed.data.website?.trim() || null,
        numberFormat: parsed.data.numberFormat,
        advanceTaxPolicy: parsed.data.advanceTaxPolicy,
        updatedAt: new Date(),
      })
      .where(eq(tenants.id, t.tenantId))
      .returning();

    await writeAuditLog(tx, {
      tenantId: t.tenantId,
      actorUserId: auth.ctx.userId,
      action: 'BUSINESS_SETTINGS_UPDATED',
      entityType: 'tenant',
      entityId: t.tenantId,
      metadata: {
        numberFormat: parsed.data.numberFormat,
        vatRegistered: parsed.data.vatRegistered,
        advanceTaxPolicy: parsed.data.advanceTaxPolicy,
      },
      ipAddress: ip,
    });

    return row;
  });

  return NextResponse.json({ tenant: updated });
}
