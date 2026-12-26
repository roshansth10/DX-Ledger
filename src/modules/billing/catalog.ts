import { and, asc, eq, ilike, or } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import { catalogItems } from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';
import type { TaxClass } from '@/lib/money';

export interface CatalogItemDto {
  id: string;
  sku: string | null;
  name: string;
  category: string;
  itemType: 'PRODUCT' | 'SERVICE' | 'PACKAGE' | 'ADDON';
  unit: string;
  sellingPricePaisa: string;
  purchaseCostPaisa: string | null;
  taxClass: TaxClass;
  description: string | null;
  isActive: boolean;
  archivedAt: string | null;
}

function toDto(row: typeof catalogItems.$inferSelect): CatalogItemDto {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    category: row.category,
    itemType: row.itemType,
    unit: row.unit,
    sellingPricePaisa: row.sellingPricePaisa.toString(),
    purchaseCostPaisa: row.purchaseCostPaisa !== null ? row.purchaseCostPaisa.toString() : null,
    taxClass: row.taxClass,
    description: row.description,
    isActive: row.isActive,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
  };
}

export async function listCatalogItems(
  ctx: { tenantId: string; userId: string },
  options: { search?: string; includeArchived?: boolean; category?: string } = {},
): Promise<CatalogItemDto[]> {
  return withTenantTx(ctx, async (tx) => {
    const conditions = [eq(catalogItems.tenantId, ctx.tenantId)];
    if (!options.includeArchived) {
      conditions.push(eq(catalogItems.isActive, true));
    }
    if (options.category) {
      conditions.push(eq(catalogItems.category, options.category));
    }
    if (options.search?.trim()) {
      const pattern = `%${options.search.trim()}%`;
      conditions.push(
        or(
          ilike(catalogItems.name, pattern),
          ilike(catalogItems.sku, pattern),
          ilike(catalogItems.category, pattern),
        )!,
      );
    }

    const rows = await tx
      .select()
      .from(catalogItems)
      .where(and(...conditions))
      .orderBy(asc(catalogItems.category), asc(catalogItems.name));
    return rows.map(toDto);
  });
}

export async function createCatalogItem(
  ctx: { tenantId: string; userId: string },
  input: {
    sku?: string | null;
    name: string;
    category: string;
    itemType: 'PRODUCT' | 'SERVICE' | 'PACKAGE' | 'ADDON';
    unit: string;
    sellingPricePaisa: bigint;
    purchaseCostPaisa?: bigint | null;
    taxClass: TaxClass;
    description?: string | null;
  },
  ipAddress?: string | null,
): Promise<CatalogItemDto> {
  return withTenantTx(ctx, async (tx) => {
    const [row] = await tx
      .insert(catalogItems)
      .values({
        tenantId: ctx.tenantId,
        sku: input.sku?.trim() || null,
        name: input.name.trim(),
        category: input.category.trim() || 'General',
        itemType: input.itemType,
        unit: input.unit.trim() || 'Unit',
        sellingPricePaisa: input.sellingPricePaisa,
        purchaseCostPaisa: input.purchaseCostPaisa ?? null,
        taxClass: input.taxClass,
        description: input.description?.trim() || null,
        isActive: true,
      })
      .returning();

    if (!row) throw new Error('Failed to create catalogue item');

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'CATALOG_ITEM_CREATED',
      entityType: 'catalog_item',
      entityId: row.id,
      metadata: { name: row.name, taxClass: row.taxClass },
      ipAddress,
    });

    return toDto(row);
  });
}

export async function updateCatalogItem(
  ctx: { tenantId: string; userId: string },
  id: string,
  input: Partial<{
    sku: string | null;
    name: string;
    category: string;
    itemType: 'PRODUCT' | 'SERVICE' | 'PACKAGE' | 'ADDON';
    unit: string;
    sellingPricePaisa: bigint;
    purchaseCostPaisa: bigint | null;
    taxClass: TaxClass;
    description: string | null;
    isActive: boolean;
  }>,
  ipAddress?: string | null,
): Promise<CatalogItemDto | null> {
  return withTenantTx(ctx, async (tx) => {
    const [row] = await tx
      .update(catalogItems)
      .set({
        ...(input.sku !== undefined ? { sku: input.sku?.trim() || null } : {}),
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.category !== undefined ? { category: input.category.trim() || 'General' } : {}),
        ...(input.itemType !== undefined ? { itemType: input.itemType } : {}),
        ...(input.unit !== undefined ? { unit: input.unit.trim() || 'Unit' } : {}),
        ...(input.sellingPricePaisa !== undefined ? { sellingPricePaisa: input.sellingPricePaisa } : {}),
        ...(input.purchaseCostPaisa !== undefined ? { purchaseCostPaisa: input.purchaseCostPaisa } : {}),
        ...(input.taxClass !== undefined ? { taxClass: input.taxClass } : {}),
        ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
        ...(input.isActive !== undefined
          ? { isActive: input.isActive, archivedAt: input.isActive ? null : new Date() }
          : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(catalogItems.id, id), eq(catalogItems.tenantId, ctx.tenantId)))
      .returning();

    if (!row) return null;

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: input.isActive === false ? 'CATALOG_ITEM_ARCHIVED' : 'CATALOG_ITEM_UPDATED',
      entityType: 'catalog_item',
      entityId: row.id,
      metadata: { name: row.name, isActive: row.isActive },
      ipAddress,
    });

    return toDto(row);
  });
}
