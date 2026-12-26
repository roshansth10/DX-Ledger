import { NextResponse } from 'next/server';
import { asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { hashPassword } from '@/lib/auth/password';
import { createAuthToken } from '@/lib/auth/tokens';
import crypto from 'node:crypto';
import { getDb, withPlatformAdminTx } from '@/db';
import {
  expenseCategories,
  fiscalYears,
  regulatoryApprovals,
  taxRates,
  tenantBranches,
  tenantMemberships,
  tenantModules,
  tenants,
  users,
  type ModuleKey,
} from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';
import { extractClientIp, requireApiPlatformAdmin, verifyCsrfOrigin } from '@/lib/auth/guards';
import { adToBs, getFiscalYearBounds } from '@/lib/nepali-date';

const onboardSchema = z.object({
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{2,59}$/),
  displayName: z.string().trim().min(2).max(120),
  legalName: z.string().trim().min(2).max(180),
  businessCategory: z.string().trim().min(2).max(60).default('GENERAL'),
  panNumber: z.string().trim().max(32).optional().nullable(),
  vatRegistered: z.boolean().default(false),
  address: z.string().trim().max(240).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  email: z.string().trim().email().max(160).optional().or(z.literal('')).nullable(),
  branchName: z.string().trim().min(2).max(80).default('Head Office'),
  subscriptionPlan: z.string().trim().min(2).max(40).default('CORE_BILLING'),
  billingArrangement: z
    .enum(['ONE_TIME_LICENSE', 'ANNUAL_MAINTENANCE', 'SUBSCRIPTION'])
    .default('SUBSCRIPTION'),
  subscriptionExpiresAt: z.string().optional().nullable(),
  enableVenue: z.boolean().default(false),
  enablePublicWebsite: z.boolean().default(false),
  ownerName: z.string().trim().min(2).max(120),
  ownerEmail: z.string().trim().email().max(160),
});

const patchTenantSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'ARCHIVED']).optional(),
  subscriptionPlan: z.string().min(2).max(40).optional(),
  billingArrangement: z
    .enum(['ONE_TIME_LICENSE', 'ANNUAL_MAINTENANCE', 'SUBSCRIPTION'])
    .optional(),
  subscriptionExpiresAt: z.string().nullable().optional(),
  moduleKey: z
    .enum(['venue_banquet', 'public_venue_site', 'retail_pos', 'hotel_resort', 'service_pro'])
    .optional(),
  isEnabled: z.boolean().optional(),
  regulatoryState: z
    .enum(['DOCUMENT_PREP', 'PENDING_VERIFICATION', 'APPROVED_PAN', 'APPROVED_VAT', 'CBMS_ENABLED'])
    .optional(),
  evidenceReference: z.string().trim().max(240).optional(),
  panVatVerified: z.string().trim().max(40).optional(),
  notes: z.string().trim().max(500).optional(),
});

const ESSENTIAL_EXPENSE_CATEGORIES = [
  ['Rent', 'RENT'],
  ['Utilities', 'UTILITIES'],
  ['Salaries & Wages', 'SALARIES'],
  ['Transportation', 'TRANSPORT'],
  ['Food & Supplies', 'FOOD'],
  ['Marketing', 'MARKETING'],
  ['Internet & Telecom', 'INTERNET'],
  ['Office Expenses', 'OFFICE'],
] as const;

export async function GET() {
  const auth = await requireApiPlatformAdmin();
  if (auth.error) return auth.error;

  const list = await withPlatformAdminTx(auth.ctx.userId, async (tx) => {
    const tenantRows = await tx
      .select({
        id: tenants.id,
        slug: tenants.slug,
        displayName: tenants.displayName,
        legalName: tenants.legalName,
        businessCategory: tenants.businessCategory,
        complianceMode: tenants.complianceMode,
        regulatoryState: tenants.regulatoryState,
        subscriptionPlan: tenants.subscriptionPlan,
        billingArrangement: tenants.billingArrangement,
        subscriptionExpiresAt: tenants.subscriptionExpiresAt,
        status: tenants.status,
        createdAt: tenants.createdAt,
      })
      .from(tenants)
      .orderBy(asc(tenants.displayName));

    const results = [];
    for (const t of tenantRows) {
      const mods = await tx
        .select({ moduleKey: tenantModules.moduleKey, isEnabled: tenantModules.isEnabled })
        .from(tenantModules)
        .where(eq(tenantModules.tenantId, t.id));
      const [memberCount] = await tx
        .select({ c: sql<number>`count(*)::int` })
        .from(tenantMemberships)
        .where(eq(tenantMemberships.tenantId, t.id));
      const [branchCount] = await tx
        .select({ c: sql<number>`count(*)::int` })
        .from(tenantBranches)
        .where(eq(tenantBranches.tenantId, t.id));

      results.push({
        ...t,
        subscriptionExpiresAt: t.subscriptionExpiresAt?.toISOString() ?? null,
        createdAt: t.createdAt.toISOString(),
        modules: mods,
        usersCount: Number(memberCount?.c ?? 0),
        branchesCount: Number(branchCount?.c ?? 0),
      });
    }
    return results;
  });

  return NextResponse.json({
    tenants: list,
    irdListingEnvApproved: process.env.COMPLIANCE_IRD_LISTING_APPROVED === 'true',
  });
}

/**
 * Clean client onboarding: creates zero fictional transactions, customers, or bookings.
 * Generates a single-use invitation link for the initial business owner account.
 */
export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  const auth = await requireApiPlatformAdmin();
  if (auth.error) return auth.error;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = onboardSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const d = parsed.data;
  const ip = extractClientIp(req);
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');

  // Prepare owner user outside tenant RLS scope
  const db = getDb();
  const [existingOwner] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, d.ownerEmail.toLowerCase()))
    .limit(1);

  let ownerUserId = existingOwner?.id;
  let inviteUrl: string | null = null;

  if (!ownerUserId) {
    const randomPass = crypto.randomBytes(32).toString('base64url');
    const pwHash = await hashPassword(randomPass);
    const [newUser] = await db
      .insert(users)
      .values({
        email: d.ownerEmail.toLowerCase(),
        fullName: d.ownerName,
        passwordHash: pwHash,
        isPlatformAdmin: false,
        isActive: false,
      })
      .returning({ id: users.id });
    ownerUserId = newUser!.id;
  }

  const created = await withPlatformAdminTx(auth.ctx.userId, async (tx, client) => {
    const [tenant] = await tx
      .insert(tenants)
      .values({
        slug: d.slug,
        displayName: d.displayName,
        legalName: d.legalName,
        businessCategory: d.businessCategory,
        panNumber: d.panNumber || null,
        vatRegistered: d.vatRegistered,
        address: d.address || null,
        phone: d.phone || null,
        email: d.email || null,
        subscriptionPlan: d.subscriptionPlan,
        billingArrangement: d.billingArrangement,
        subscriptionExpiresAt: d.subscriptionExpiresAt ? new Date(d.subscriptionExpiresAt) : null,
        complianceMode: 'INTERNAL',
        regulatoryState: 'DOCUMENT_PREP',
        currency: 'NPR',
        timezone: 'Asia/Kathmandu',
        status: 'ACTIVE',
      })
      .returning();

    if (!tenant) throw new Error('Failed to create tenant');

    const modulesToInsert: Array<{ tenantId: string; moduleKey: ModuleKey; isEnabled: boolean }> = [
      { tenantId: tenant.id, moduleKey: 'core_billing', isEnabled: true },
      { tenantId: tenant.id, moduleKey: 'venue_banquet', isEnabled: d.enableVenue },
      {
        tenantId: tenant.id,
        moduleKey: 'public_venue_site',
        isEnabled: d.enableVenue && d.enablePublicWebsite,
      },
    ];
    await tx.insert(tenantModules).values(modulesToInsert);

    const [branch] = await tx
      .insert(tenantBranches)
      .values({
        tenantId: tenant.id,
        code: 'HQ',
        name: d.branchName,
        address: d.address || null,
        phone: d.phone || null,
        isDefault: true,
        isActive: true,
      })
      .returning();

    await tx.insert(tenantMemberships).values({
      tenantId: tenant.id,
      userId: ownerUserId!,
      branchId: branch!.id,
      role: 'OWNER',
      isActive: true,
    });

    // Switch local tenant context ONLY to initialize required non-financial configuration
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenant.id]);
    const bsNow = adToBs(new Date());
    const fyStartYear = bsNow.month >= 4 ? bsNow.year : bsNow.year - 1;
    const fyCode = `${fyStartYear}/${String((fyStartYear + 1) % 100).padStart(2, '0')}`;
    const fy = getFiscalYearBounds(fyCode);
    await tx.insert(fiscalYears).values({
      tenantId: tenant.id,
      code: fy.code,
      bsStartDate: fy.bsStartDate,
      bsEndDate: fy.bsEndDate,
      adStartAt: fy.adStartAt,
      adEndAt: fy.adEndAt,
      isActive: true,
      isClosed: false,
    });

    await tx.insert(taxRates).values([
      { tenantId: tenant.id, code: 'VAT_13', name: 'Standard VAT 13%', rateBps: 1300, effectiveFrom: '2020-01-01' },
      { tenantId: tenant.id, code: 'EXEMPT', name: 'VAT Exempt', rateBps: 0, effectiveFrom: '2020-01-01' },
      { tenantId: tenant.id, code: 'NON_VAT', name: 'PAN Non-VAT', rateBps: 0, effectiveFrom: '2020-01-01' },
    ]);

    await tx.insert(expenseCategories).values(
      ESSENTIAL_EXPENSE_CATEGORIES.map(([name, code]) => ({
        tenantId: tenant.id,
        name,
        code,
        isActive: true,
      })),
    );

    await writeAuditLog(tx, {
      tenantId: null,
      actorUserId: auth.ctx.userId,
      action: 'TENANT_ONBOARDED',
      entityType: 'tenant',
      entityId: tenant.id,
      metadata: {
        slug: tenant.slug,
        enableVenue: d.enableVenue,
        enablePublicWebsite: d.enableVenue && d.enablePublicWebsite,
        billingArrangement: d.billingArrangement,
      },
      ipAddress: ip,
    });

    return tenant;
  });

  if (!existingOwner) {
    const tok = await createAuthToken({
      userId: ownerUserId!,
      tenantId: created.id,
      tokenType: 'INVITATION',
      createdBy: auth.ctx.userId,
      metadata: { role: 'OWNER', slug: created.slug },
    });
    inviteUrl = `${baseUrl}/accept-invite?token=${encodeURIComponent(tok.rawToken)}`;
  }

  return NextResponse.json(
    { tenant: created, ownerInviteUrl: inviteUrl },
    { status: 201 },
  );
}

export async function PATCH(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  const auth = await requireApiPlatformAdmin();
  if (auth.error) return auth.error;

  const url = new URL(req.url);
  const tenantId = url.searchParams.get('id');
  if (!tenantId || !/^[0-9a-f-]{36}$/i.test(tenantId)) {
    return NextResponse.json({ error: 'Valid tenant id query param required' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = patchTenantSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed' }, { status: 400 });
  }

  // Hard regulatory compliance activation gate
  if (
    parsed.data.regulatoryState &&
    ['APPROVED_PAN', 'APPROVED_VAT', 'CBMS_ENABLED'].includes(parsed.data.regulatoryState)
  ) {
    if (process.env.COMPLIANCE_IRD_LISTING_APPROVED !== 'true') {
      return NextResponse.json(
        {
          error:
            'Blocked by compliance gate: COMPLIANCE_IRD_LISTING_APPROVED must be true after official IRD listing verification before activating regulated tax billing.',
        },
        { status: 403 },
      );
    }
    if (!parsed.data.evidenceReference || parsed.data.evidenceReference.length < 5) {
      return NextResponse.json(
        { error: 'An official approval evidence reference is required.' },
        { status: 400 },
      );
    }
  }

  const ip = extractClientIp(req);
  await withPlatformAdminTx(auth.ctx.userId, async (tx) => {
    const patchFields: Record<string, unknown> = { updatedAt: new Date() };
    if (parsed.data.status) patchFields.status = parsed.data.status;
    if (parsed.data.subscriptionPlan) patchFields.subscriptionPlan = parsed.data.subscriptionPlan;
    if (parsed.data.billingArrangement) patchFields.billingArrangement = parsed.data.billingArrangement;
    if (parsed.data.subscriptionExpiresAt !== undefined) {
      patchFields.subscriptionExpiresAt = parsed.data.subscriptionExpiresAt
        ? new Date(parsed.data.subscriptionExpiresAt)
        : null;
    }
    if (parsed.data.regulatoryState) {
      patchFields.regulatoryState = parsed.data.regulatoryState;
      if (['APPROVED_VAT', 'CBMS_ENABLED'].includes(parsed.data.regulatoryState)) {
        patchFields.complianceMode = 'IRD_LIVE';
      }
    }

    if (Object.keys(patchFields).length > 1) {
      await tx.update(tenants).set(patchFields).where(eq(tenants.id, tenantId));
    }

    if (parsed.data.regulatoryState) {
      await tx.insert(regulatoryApprovals).values({
        tenantId,
        targetState: parsed.data.regulatoryState,
        evidenceReference: parsed.data.evidenceReference ?? 'PENDING_VERIFICATION',
        panVatVerified: parsed.data.panVatVerified ?? null,
        approvedByUserId: auth.ctx.userId,
        notes: parsed.data.notes ?? null,
      });
    }

    if (parsed.data.moduleKey && typeof parsed.data.isEnabled === 'boolean') {
      await tx
        .insert(tenantModules)
        .values({
          tenantId,
          moduleKey: parsed.data.moduleKey,
          isEnabled: parsed.data.isEnabled,
          enabledAt: parsed.data.isEnabled ? new Date() : null,
        })
        .onConflictDoUpdate({
          target: [tenantModules.tenantId, tenantModules.moduleKey],
          set: {
            isEnabled: parsed.data.isEnabled,
            enabledAt: parsed.data.isEnabled ? new Date() : null,
          },
        });
    }

    await writeAuditLog(tx, {
      tenantId: null,
      actorUserId: auth.ctx.userId,
      action: 'TENANT_CONFIG_UPDATED',
      entityType: 'tenant',
      entityId: tenantId,
      metadata: parsed.data,
      ipAddress: ip,
    });
  });

  return NextResponse.json({ ok: true });
}
