import { and, asc, desc, eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import {
  catalogItems,
  venueGalleryItems,
  venueHalls,
  venueMediaAssets,
  venuePackages,
  venueWebsites,
  type GalleryCategory,
} from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';
import {
  saveTenantMediaFile,
  sanitizeDisplayFilename,
  validateUploadedImage,
} from '@/lib/media-storage';
import {
  buildDefaultWebsiteConfig,
  isSafePublicUrl,
  websiteConfigSchema,
  type WebsiteConfig,
} from './website-config';

export async function getWebsiteAdminData(ctx: { tenantId: string; userId: string }) {
  return withTenantTx(ctx, async (tx) => {
    const [site] = await tx
      .select()
      .from(venueWebsites)
      .where(eq(venueWebsites.tenantId, ctx.tenantId))
      .limit(1);

    const halls = await tx
      .select({
        id: venueHalls.id,
        name: venueHalls.name,
        code: venueHalls.code,
        isActive: venueHalls.isActive,
        archivedAt: venueHalls.archivedAt,
        isPublic: venueHalls.isPublic,
        publicSlug: venueHalls.publicSlug,
        publicSummary: venueHalls.publicSummary,
        publicHighlights: venueHalls.publicHighlights,
        showBaseRentPublic: venueHalls.showBaseRentPublic,
        maxCapacity: venueHalls.maxCapacity,
      })
      .from(venueHalls)
      .where(eq(venueHalls.tenantId, ctx.tenantId))
      .orderBy(asc(venueHalls.name));

    const packages = await tx
      .select({
        id: venuePackages.id,
        name: venuePackages.name,
        tier: venuePackages.tier,
        isActive: venuePackages.isActive,
        isPublic: venuePackages.isPublic,
        publicSortOrder: venuePackages.publicSortOrder,
        publicConditions: venuePackages.publicConditions,
      })
      .from(venuePackages)
      .where(eq(venuePackages.tenantId, ctx.tenantId))
      .orderBy(asc(venuePackages.publicSortOrder), asc(venuePackages.name));

    const addons = await tx
      .select({
        id: catalogItems.id,
        name: catalogItems.name,
        isVenueAddon: catalogItems.isVenueAddon,
        isPublicAddon: catalogItems.isPublicAddon,
        publicDescription: catalogItems.publicDescription,
        pricingMethod: catalogItems.pricingMethod,
        sellingPricePaisa: catalogItems.sellingPricePaisa,
        isActive: catalogItems.isActive,
      })
      .from(catalogItems)
      .where(and(eq(catalogItems.tenantId, ctx.tenantId), eq(catalogItems.isVenueAddon, true)))
      .orderBy(asc(catalogItems.name));

    const gallery = await tx
      .select()
      .from(venueGalleryItems)
      .where(eq(venueGalleryItems.tenantId, ctx.tenantId))
      .orderBy(asc(venueGalleryItems.sortOrder), desc(venueGalleryItems.createdAt));

    const media = await tx
      .select({
        id: venueMediaAssets.id,
        originalFilename: venueMediaAssets.originalFilename,
        mimeType: venueMediaAssets.mimeType,
        byteSize: venueMediaAssets.byteSize,
        createdAt: venueMediaAssets.createdAt,
      })
      .from(venueMediaAssets)
      .where(eq(venueMediaAssets.tenantId, ctx.tenantId))
      .orderBy(desc(venueMediaAssets.createdAt))
      .limit(50);

    return {
      website: site
        ? {
            id: site.id,
            status: site.status,
            customDomain: site.customDomain,
            publishedAt: site.publishedAt?.toISOString() ?? null,
            noindex: site.noindex,
            draftConfig: site.draftConfig as WebsiteConfig,
            hasUnpublishedChanges:
              JSON.stringify(site.draftConfig) !== JSON.stringify(site.publishedConfig ?? null),
            updatedAt: site.updatedAt.toISOString(),
          }
        : null,
      halls: halls.map((h) => ({ ...h, archivedAt: h.archivedAt?.toISOString() ?? null })),
      packages,
      addons: addons.map((a) => ({ ...a, sellingPricePaisa: a.sellingPricePaisa.toString() })),
      gallery: gallery.map((g) => ({ ...g, createdAt: g.createdAt.toISOString() })),
      media: media.map((m) => ({ ...m, createdAt: m.createdAt.toISOString() })),
    };
  });
}

export async function updateWebsiteDraft(
  ctx: { tenantId: string; userId: string },
  input: {
    draftConfig?: WebsiteConfig;
    noindex?: boolean;
    hallVisibility?: Array<{
      id: string;
      isPublic: boolean;
      publicSlug?: string | null;
      publicSummary?: string | null;
      publicHighlights?: string[];
      showBaseRentPublic?: boolean;
    }>;
    packageVisibility?: Array<{
      id: string;
      isPublic: boolean;
      publicSortOrder?: number;
      publicConditions?: string | null;
    }>;
    addonVisibility?: Array<{
      id: string;
      isPublicAddon: boolean;
      publicDescription?: string | null;
    }>;
  },
  ipAddress?: string | null,
) {
  return withTenantTx(ctx, async (tx) => {
    if (input.draftConfig) {
      const parsed = websiteConfigSchema.parse(input.draftConfig);
      if (
        !isSafePublicUrl(parsed.hero.imageUrl) ||
        !isSafePublicUrl(parsed.intro.imageUrl) ||
        !isSafePublicUrl(parsed.about.imageUrl) ||
        !isSafePublicUrl(parsed.logoUrl) ||
        !isSafePublicUrl(parsed.contact.instagramUrl) ||
        !isSafePublicUrl(parsed.contact.facebookUrl) ||
        !isSafePublicUrl(parsed.contact.mapEmbedUrl)
      ) {
        throw new Error('Only relative paths or HTTPS URLs are permitted.');
      }

      const [existing] = await tx
        .select({ id: venueWebsites.id })
        .from(venueWebsites)
        .where(eq(venueWebsites.tenantId, ctx.tenantId))
        .limit(1);

      if (existing) {
        await tx
          .update(venueWebsites)
          .set({
            draftConfig: parsed as unknown as Record<string, unknown>,
            ...(input.noindex !== undefined ? { noindex: input.noindex } : {}),
            updatedBy: ctx.userId,
            updatedAt: new Date(),
          })
          .where(eq(venueWebsites.tenantId, ctx.tenantId));
      } else {
        await tx.insert(venueWebsites).values({
          tenantId: ctx.tenantId,
          status: 'DRAFT',
          noindex: input.noindex ?? true,
          draftConfig: parsed as unknown as Record<string, unknown>,
          updatedBy: ctx.userId,
        });
      }
    } else if (input.noindex !== undefined) {
      await tx
        .update(venueWebsites)
        .set({ noindex: input.noindex, updatedBy: ctx.userId, updatedAt: new Date() })
        .where(eq(venueWebsites.tenantId, ctx.tenantId));
    }

    if (input.hallVisibility?.length) {
      for (const h of input.hallVisibility) {
        await tx
          .update(venueHalls)
          .set({
            isPublic: h.isPublic,
            ...(h.publicSlug !== undefined
              ? { publicSlug: h.publicSlug?.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-') || null }
              : {}),
            ...(h.publicSummary !== undefined ? { publicSummary: h.publicSummary?.trim() || null } : {}),
            ...(h.publicHighlights !== undefined ? { publicHighlights: h.publicHighlights } : {}),
            ...(h.showBaseRentPublic !== undefined ? { showBaseRentPublic: h.showBaseRentPublic } : {}),
          })
          .where(and(eq(venueHalls.id, h.id), eq(venueHalls.tenantId, ctx.tenantId)));
      }
    }

    if (input.packageVisibility?.length) {
      for (const p of input.packageVisibility) {
        await tx
          .update(venuePackages)
          .set({
            isPublic: p.isPublic,
            ...(p.publicSortOrder !== undefined ? { publicSortOrder: p.publicSortOrder } : {}),
            ...(p.publicConditions !== undefined
              ? { publicConditions: p.publicConditions?.trim() || null }
              : {}),
          })
          .where(and(eq(venuePackages.id, p.id), eq(venuePackages.tenantId, ctx.tenantId)));
      }
    }

    if (input.addonVisibility?.length) {
      for (const a of input.addonVisibility) {
        await tx
          .update(catalogItems)
          .set({
            isPublicAddon: a.isPublicAddon,
            ...(a.publicDescription !== undefined
              ? { publicDescription: a.publicDescription?.trim() || null }
              : {}),
          })
          .where(and(eq(catalogItems.id, a.id), eq(catalogItems.tenantId, ctx.tenantId)));
      }
    }

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'VENUE_WEBSITE_DRAFT_UPDATED',
      entityType: 'venue_website',
      entityId: ctx.tenantId,
      metadata: {
        updatedConfig: Boolean(input.draftConfig),
        updatedHalls: input.hallVisibility?.length ?? 0,
        updatedPackages: input.packageVisibility?.length ?? 0,
        updatedAddons: input.addonVisibility?.length ?? 0,
      },
      ipAddress,
    });

    return { ok: true };
  });
}

export async function publishOrUnpublishWebsite(
  ctx: { tenantId: string; userId: string },
  action: 'PUBLISH' | 'UNPUBLISH',
  tenantName: string,
  ipAddress?: string | null,
) {
  return withTenantTx(ctx, async (tx) => {
    const [site] = await tx
      .select()
      .from(venueWebsites)
      .where(eq(venueWebsites.tenantId, ctx.tenantId))
      .limit(1);

    if (action === 'PUBLISH') {
      const cfg =
        site && Object.keys(site.draftConfig ?? {}).length > 0
          ? websiteConfigSchema.parse(site.draftConfig)
          : buildDefaultWebsiteConfig(tenantName);

      if (site) {
        await tx
          .update(venueWebsites)
          .set({
            status: 'PUBLISHED',
            publishedConfig: cfg as unknown as Record<string, unknown>,
            draftConfig: cfg as unknown as Record<string, unknown>,
            publishedAt: new Date(),
            publishedBy: ctx.userId,
            updatedAt: new Date(),
          })
          .where(eq(venueWebsites.tenantId, ctx.tenantId));
      } else {
        await tx.insert(venueWebsites).values({
          tenantId: ctx.tenantId,
          status: 'PUBLISHED',
          noindex: true,
          draftConfig: cfg as unknown as Record<string, unknown>,
          publishedConfig: cfg as unknown as Record<string, unknown>,
          publishedAt: new Date(),
          publishedBy: ctx.userId,
          updatedBy: ctx.userId,
        });
      }
    } else if (site) {
      await tx
        .update(venueWebsites)
        .set({
          status: 'DRAFT',
          updatedBy: ctx.userId,
          updatedAt: new Date(),
        })
        .where(eq(venueWebsites.tenantId, ctx.tenantId));
    }

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: action === 'PUBLISH' ? 'VENUE_WEBSITE_PUBLISHED' : 'VENUE_WEBSITE_UNPUBLISHED',
      entityType: 'venue_website',
      entityId: ctx.tenantId,
      metadata: { action },
      ipAddress,
    });

    return { ok: true, status: action === 'PUBLISH' ? 'PUBLISHED' : 'DRAFT' };
  });
}

export async function createGalleryItem(
  ctx: { tenantId: string; userId: string },
  input: {
    category: GalleryCategory;
    title: string;
    caption?: string | null;
    altText: string;
    imageUrl: string;
    sortOrder?: number;
    isPublished?: boolean;
    isFeatured?: boolean;
  },
  ipAddress?: string | null,
) {
  if (!isSafePublicUrl(input.imageUrl)) {
    throw new Error('Only relative image paths or HTTPS URLs are permitted.');
  }
  return withTenantTx(ctx, async (tx) => {
    const [created] = await tx
      .insert(venueGalleryItems)
      .values({
        tenantId: ctx.tenantId,
        category: input.category,
        title: input.title.trim(),
        caption: input.caption?.trim() || null,
        altText: input.altText.trim(),
        imageUrl: input.imageUrl.trim(),
        sortOrder: input.sortOrder ?? 0,
        isPublished: input.isPublished ?? true,
        isFeatured: input.isFeatured ?? false,
        createdBy: ctx.userId,
      })
      .returning();

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'VENUE_GALLERY_CREATED',
      entityType: 'venue_gallery_item',
      entityId: created!.id,
      metadata: { category: created!.category, title: created!.title },
      ipAddress,
    });

    return created!;
  });
}

export async function updateGalleryItem(
  ctx: { tenantId: string; userId: string },
  id: string,
  patch: {
    title?: string;
    caption?: string | null;
    altText?: string;
    category?: GalleryCategory;
    sortOrder?: number;
    isPublished?: boolean;
    isFeatured?: boolean;
  },
) {
  return withTenantTx(ctx, async (tx) => {
    const [updated] = await tx
      .update(venueGalleryItems)
      .set({
        ...(patch.title !== undefined ? { title: patch.title.trim() } : {}),
        ...(patch.caption !== undefined ? { caption: patch.caption?.trim() || null } : {}),
        ...(patch.altText !== undefined ? { altText: patch.altText.trim() } : {}),
        ...(patch.category !== undefined ? { category: patch.category } : {}),
        ...(patch.sortOrder !== undefined ? { sortOrder: patch.sortOrder } : {}),
        ...(patch.isPublished !== undefined ? { isPublished: patch.isPublished } : {}),
        ...(patch.isFeatured !== undefined ? { isFeatured: patch.isFeatured } : {}),
      })
      .where(and(eq(venueGalleryItems.id, id), eq(venueGalleryItems.tenantId, ctx.tenantId)))
      .returning();
    return updated ?? null;
  });
}

export async function deleteGalleryItem(ctx: { tenantId: string; userId: string }, id: string) {
  return withTenantTx(ctx, async (tx) => {
    const [deleted] = await tx
      .delete(venueGalleryItems)
      .where(and(eq(venueGalleryItems.id, id), eq(venueGalleryItems.tenantId, ctx.tenantId)))
      .returning({ id: venueGalleryItems.id });
    return Boolean(deleted);
  });
}

export async function uploadVenueMediaAsset(
  ctx: { tenantId: string; userId: string; tenantSlug: string },
  fileBuffer: Buffer,
  originalFilename: string,
  declaredMime?: string | null,
  ipAddress?: string | null,
) {
  const checked = validateUploadedImage(fileBuffer, declaredMime);
  if (!checked.ok) {
    return { ok: false as const, error: checked.error };
  }

  const safeName = sanitizeDisplayFilename(originalFilename);
  const storageKey = await saveTenantMediaFile(ctx.tenantId, checked.ext, checked.sanitizedBytes);

  const asset = await withTenantTx(ctx, async (tx) => {
    const [row] = await tx
      .insert(venueMediaAssets)
      .values({
        tenantId: ctx.tenantId,
        storageKey,
        originalFilename: safeName,
        mimeType: checked.mimeType,
        byteSize: checked.sanitizedBytes.length,
        sha256Hex: checked.sha256Hex,
        isPublic: true,
        uploadedBy: ctx.userId,
      })
      .returning();

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'VENUE_MEDIA_UPLOADED',
      entityType: 'venue_media_asset',
      entityId: row!.id,
      metadata: { mimeType: row!.mimeType, byteSize: row!.byteSize },
      ipAddress,
    });

    return row!;
  });

  return {
    ok: true as const,
    asset: {
      id: asset.id,
      mimeType: asset.mimeType,
      byteSize: asset.byteSize,
      publicUrl: `/api/public/v/${ctx.tenantSlug}/media/${asset.id}`,
    },
  };
}
