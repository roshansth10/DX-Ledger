import { and, asc, desc, eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import {
  catalogItems,
  venueMenuItems,
  venuePackages,
  venuePackageVersions,
  type MenuItemCategory,
  type TenantRole,
} from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';

function canSeeCosts(role: TenantRole | null): boolean {
  return role === 'OWNER' || role === 'MANAGER';
}

export async function listMenuItems(
  ctx: { tenantId: string; userId: string; role: TenantRole | null },
  includeInactive = false,
) {
  const showCost = canSeeCosts(ctx.role);
  return withTenantTx(ctx, async (tx) => {
    const conds = [eq(venueMenuItems.tenantId, ctx.tenantId)];
    if (!includeInactive) conds.push(eq(venueMenuItems.isActive, true));
    const rows = await tx
      .select()
      .from(venueMenuItems)
      .where(and(...conds))
      .orderBy(asc(venueMenuItems.category), asc(venueMenuItems.name));

    return rows.map((m) => ({
      id: m.id,
      name: m.name,
      category: m.category,
      description: m.description,
      isVeg: m.isVeg,
      dietaryNotes: m.dietaryNotes,
      allergens: m.allergens,
      ...(showCost ? { estimatedCostPaisa: m.estimatedCostPaisa?.toString() ?? null } : {}),
      isActive: m.isActive,
    }));
  });
}

export async function createMenuItem(
  ctx: { tenantId: string; userId: string },
  input: {
    name: string;
    category: MenuItemCategory;
    description?: string | null;
    isVeg: boolean;
    dietaryNotes?: string | null;
    allergens?: string | null;
    estimatedCostPaisa?: bigint | null;
  },
) {
  return withTenantTx(ctx, async (tx) => {
    const [created] = await tx
      .insert(venueMenuItems)
      .values({
        tenantId: ctx.tenantId,
        name: input.name.trim(),
        category: input.category,
        description: input.description?.trim() || null,
        isVeg: input.isVeg,
        dietaryNotes: input.dietaryNotes?.trim() || null,
        allergens: input.allergens?.trim() || null,
        estimatedCostPaisa: input.estimatedCostPaisa ?? null,
      })
      .returning();
    return created!;
  });
}

export async function listPackagesWithVersions(
  ctx: { tenantId: string; userId: string },
) {
  return withTenantTx(ctx, async (tx) => {
    const pkgs = await tx
      .select()
      .from(venuePackages)
      .where(eq(venuePackages.tenantId, ctx.tenantId))
      .orderBy(asc(venuePackages.tier), asc(venuePackages.name));

    const vers = await tx
      .select()
      .from(venuePackageVersions)
      .where(eq(venuePackageVersions.tenantId, ctx.tenantId))
      .orderBy(desc(venuePackageVersions.versionNo));

    const versByPkg = new Map<string, typeof vers>();
    for (const v of vers) {
      const list = versByPkg.get(v.packageId) ?? [];
      list.push(v);
      versByPkg.set(v.packageId, list);
    }

    return pkgs.map((p) => {
      const pVers = (versByPkg.get(p.id) ?? []).map((v) => ({
        id: v.id,
        versionNo: v.versionNo,
        perPlatePricePaisa: v.perPlatePricePaisa.toString(),
        minGuests: v.minGuests,
        includedMenuItemIds: v.includedMenuItemIds,
        includedMenuSnapshot: v.includedMenuSnapshot,
        allowedSubstitutions: v.allowedSubstitutions,
        includedServices: v.includedServices,
        surchargesJson: v.surchargesJson,
        effectiveFrom: v.effectiveFrom,
        notes: v.notes,
        createdAt: v.createdAt.toISOString(),
      }));
      return {
        id: p.id,
        code: p.code,
        tier: p.tier,
        name: p.name,
        description: p.description,
        isActive: p.isActive,
        currentVersionNo: p.currentVersionNo,
        currentVersion: pVers[0] ?? null,
        versions: pVers,
      };
    });
  });
}

export async function createPackage(
  ctx: { tenantId: string; userId: string },
  input: {
    code: string;
    tier: 'SILVER' | 'GOLD' | 'PLATINUM' | 'CUSTOM';
    name: string;
    description?: string | null;
    perPlatePricePaisa: bigint;
    minGuests: number;
    includedMenuItemIds?: string[];
    allowedSubstitutions?: string | null;
    includedServices?: string[];
    effectiveFrom: string;
    notes?: string | null;
  },
  ipAddress?: string | null,
) {
  return withTenantTx(ctx, async (tx) => {
    const allItems = await tx
      .select({ id: venueMenuItems.id, name: venueMenuItems.name, category: venueMenuItems.category, isVeg: venueMenuItems.isVeg })
      .from(venueMenuItems)
      .where(eq(venueMenuItems.tenantId, ctx.tenantId));
    const idSet = new Set(input.includedMenuItemIds ?? []);
    const snapshot = allItems.filter((i) => idSet.has(i.id));

    const [pkg] = await tx
      .insert(venuePackages)
      .values({
        tenantId: ctx.tenantId,
        code: input.code.trim().toUpperCase(),
        tier: input.tier,
        name: input.name.trim(),
        description: input.description?.trim() || null,
        currentVersionNo: 1,
      })
      .returning();

    await tx.insert(venuePackageVersions).values({
      tenantId: ctx.tenantId,
      packageId: pkg!.id,
      versionNo: 1,
      perPlatePricePaisa: input.perPlatePricePaisa,
      minGuests: input.minGuests,
      includedMenuItemIds: input.includedMenuItemIds ?? [],
      includedMenuSnapshot: snapshot,
      allowedSubstitutions: input.allowedSubstitutions?.trim() || null,
      includedServices: input.includedServices ?? [],
      effectiveFrom: input.effectiveFrom,
      notes: input.notes?.trim() || null,
      createdBy: ctx.userId,
    });

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'VENUE_PACKAGE_CREATED',
      entityType: 'venue_package',
      entityId: pkg!.id,
      metadata: { code: pkg!.code, perPlatePricePaisa: input.perPlatePricePaisa.toString() },
      ipAddress,
    });
    return pkg!;
  });
}

export async function createPackageVersion(
  ctx: { tenantId: string; userId: string },
  packageId: string,
  input: {
    perPlatePricePaisa: bigint;
    minGuests: number;
    includedMenuItemIds?: string[];
    allowedSubstitutions?: string | null;
    includedServices?: string[];
    effectiveFrom: string;
    notes?: string | null;
  },
  ipAddress?: string | null,
) {
  return withTenantTx(ctx, async (tx) => {
    const [pkg] = await tx
      .select()
      .from(venuePackages)
      .where(and(eq(venuePackages.id, packageId), eq(venuePackages.tenantId, ctx.tenantId)))
      .limit(1);
    if (!pkg) return null;

    const nextVer = pkg.currentVersionNo + 1;
    const allItems = await tx
      .select({ id: venueMenuItems.id, name: venueMenuItems.name, category: venueMenuItems.category, isVeg: venueMenuItems.isVeg })
      .from(venueMenuItems)
      .where(eq(venueMenuItems.tenantId, ctx.tenantId));
    const idSet = new Set(input.includedMenuItemIds ?? []);
    const snapshot = allItems.filter((i) => idSet.has(i.id));

    const [ver] = await tx
      .insert(venuePackageVersions)
      .values({
        tenantId: ctx.tenantId,
        packageId,
        versionNo: nextVer,
        perPlatePricePaisa: input.perPlatePricePaisa,
        minGuests: input.minGuests,
        includedMenuItemIds: input.includedMenuItemIds ?? [],
        includedMenuSnapshot: snapshot,
        allowedSubstitutions: input.allowedSubstitutions?.trim() || null,
        includedServices: input.includedServices ?? [],
        effectiveFrom: input.effectiveFrom,
        notes: input.notes?.trim() || null,
        createdBy: ctx.userId,
      })
      .returning();

    await tx
      .update(venuePackages)
      .set({ currentVersionNo: nextVer, updatedAt: new Date() })
      .where(and(eq(venuePackages.id, packageId), eq(venuePackages.tenantId, ctx.tenantId)));

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'VENUE_PACKAGE_VERSION_CREATED',
      entityType: 'venue_package',
      entityId: packageId,
      metadata: { versionNo: nextVer, perPlatePricePaisa: input.perPlatePricePaisa.toString() },
      ipAddress,
    });
    return ver!;
  });
}

/**
 * Venue add-ons are stored directly in Phase 2 catalog_items (is_venue_addon = true)
 * so there is never a duplicate pricing catalogue.
 */
export async function listVenueAddons(ctx: { tenantId: string; userId: string; role: TenantRole | null }) {
  const showCost = canSeeCosts(ctx.role);
  return withTenantTx(ctx, async (tx) => {
    const rows = await tx
      .select()
      .from(catalogItems)
      .where(
        and(
          eq(catalogItems.tenantId, ctx.tenantId),
          eq(catalogItems.isVenueAddon, true),
          eq(catalogItems.isActive, true),
        ),
      )
      .orderBy(asc(catalogItems.category), asc(catalogItems.name));

    return rows.map((c) => ({
      id: c.id,
      sku: c.sku,
      name: c.name,
      category: c.category,
      unit: c.unit,
      pricingMethod: c.pricingMethod,
      sellingPricePaisa: c.sellingPricePaisa.toString(),
      ...(showCost ? { purchaseCostPaisa: c.purchaseCostPaisa?.toString() ?? null } : {}),
      taxClass: c.taxClass,
      description: c.description,
    }));
  });
}

export async function createVenueAddon(
  ctx: { tenantId: string; userId: string },
  input: {
    sku?: string | null;
    name: string;
    category: string;
    unit: string;
    pricingMethod: 'FIXED' | 'PER_GUEST' | 'PER_PLATE' | 'PER_HOUR' | 'PER_QUANTITY' | 'CUSTOM';
    sellingPricePaisa: bigint;
    purchaseCostPaisa?: bigint | null;
    taxClass: 'TAXABLE_13' | 'EXEMPT' | 'NON_VAT';
    description?: string | null;
  },
) {
  return withTenantTx(ctx, async (tx) => {
    const [created] = await tx
      .insert(catalogItems)
      .values({
        tenantId: ctx.tenantId,
        sku: input.sku?.trim() || null,
        name: input.name.trim(),
        category: input.category.trim() || 'Add-ons',
        itemType: 'ADDON',
        unit: input.unit.trim() || 'Unit',
        pricingMethod: input.pricingMethod,
        isVenueAddon: true,
        sellingPricePaisa: input.sellingPricePaisa,
        purchaseCostPaisa: input.purchaseCostPaisa ?? null,
        taxClass: input.taxClass,
        description: input.description?.trim() || null,
      })
      .returning();
    return created!;
  });
}
