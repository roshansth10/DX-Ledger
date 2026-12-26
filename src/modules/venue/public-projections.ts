/**
 * Hardened Phase 4 public venue projection & booking inquiry service.
 *
 * Security invariants:
 * - Resolves tenants strictly by slug (never trusts client-supplied tenant IDs).
 * - Requires ACTIVE tenant + BOTH `venue_banquet` AND `public_venue_site` modules enabled.
 * - Exposes only `PUBLISHED` website configs (or authorized Owner/Manager draft preview).
 * - Runs strictly under `dx_app_user` (`NOBYPASSRLS`) via `withPublicTenantTx()`.
 * - Never exposes customer names, phone numbers, couple names, reservation details,
 *   maintenance reasons, booking codes, internal notes, or supplier/food costs.
 * - Website inquiries NEVER auto-create confirmed reservations, invoices, or payments.
 */
import crypto from 'node:crypto';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { getDb, withPublicTenantTx } from '@/db';
import {
  catalogItems,
  inAppNotifications,
  tenantBranches,
  tenantModules,
  tenants,
  venueGalleryItems,
  venueHalls,
  venueInquiries,
  venuePackageVersions,
  venuePackages,
  venueWebsites,
  type GalleryCategory,
} from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';
import { hasPermission } from '@/lib/auth/guards';
import type { AuthContext } from '@/lib/auth/session';
import { formatNpr } from '@/lib/money';
import { adToBs, formatAdIso, formatBsIso, getNepalAdParts } from '@/lib/nepali-date';
import { buildEventIntervals, expireStaleHoldsTx, resolveShiftTimesTx } from './availability';
import { sanitizePlainText, websiteConfigSchema, type WebsiteConfig } from './website-config';

export interface ResolvedPublicVenue {
  tenantId: string;
  tenantSlug: string;
  displayName: string;
  defaultBranchId: string;
  complianceMode: 'DEMO' | 'INTERNAL' | 'IRD_LIVE';
  noindex: boolean;
  isPreview: boolean;
  status: 'DRAFT' | 'PUBLISHED';
  config: WebsiteConfig;
}

export interface PublicHallDto {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  summary: string | null;
  minCapacity: number;
  maxCapacity: number;
  seatingCapacity: number | null;
  floatingCapacity: number | null;
  parkingCapacity: number | null;
  parkingInfo: string | null;
  facilities: string[];
  highlights: string[];
  photoUrls: string[];
  supportedShifts: string[];
  showBaseRentPublic: boolean;
  baseRentPaisa: string | null;
  acAvailable: boolean;
  generatorAvailable: boolean;
}

export interface PublicPackageDto {
  id: string;
  versionId: string;
  tier: string;
  name: string;
  description: string | null;
  perPlatePricePaisa: string;
  minGuests: number;
  includedServices: string[];
  conditions: string | null;
  menuSections: Array<{
    category: string;
    items: Array<{ name: string; isVeg: boolean }>;
  }>;
}

export interface PublicAddonDto {
  id: string;
  name: string;
  description: string | null;
  pricingMethod: string;
  unit: string;
  pricePaisa: string;
}

export interface PublicGalleryItemDto {
  id: string;
  category: GalleryCategory;
  title: string;
  caption: string | null;
  altText: string;
  imageUrl: string;
  isFeatured: boolean;
}

function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D+/g, '');
  if (digits.startsWith('977') && digits.length >= 13) return digits.slice(3, 13);
  return digits.slice(-10);
}

function addDaysAd(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function slugifyHall(name: string, code: string): string {
  const base = `${name}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return base || code.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

function roundHalfUpDiv(num: bigint, den: bigint): bigint {
  return (num + den / 2n) / den;
}

/**
 * Resolves a published public venue strictly by its slug.
 * Returns null (caller responds 404) if tenant is inactive, venue/website module is disabled,
 * or site is unpublished (unless an authorized Owner/Manager for that exact tenant previews it).
 */
export async function resolvePublishedVenueBySlug(
  tenantSlug: string,
  options?: { preview?: boolean; authCtx?: AuthContext | null },
): Promise<ResolvedPublicVenue | null> {
  const cleanSlug = tenantSlug.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,80}$/.test(cleanSlug)) return null;

  const db = getDb();
  const [tenant] = await db
    .select({
      id: tenants.id,
      slug: tenants.slug,
      displayName: tenants.displayName,
      status: tenants.status,
      complianceMode: tenants.complianceMode,
    })
    .from(tenants)
    .where(eq(tenants.slug, cleanSlug))
    .limit(1);

  if (!tenant || tenant.status !== 'ACTIVE') return null;

  const canPreview =
    Boolean(options?.preview) &&
    Boolean(options?.authCtx) &&
    options!.authCtx!.tenantId === tenant.id &&
    hasPermission(options!.authCtx!.role, 'venue:website_manage');

  return withPublicTenantTx(tenant.id, async (tx) => {
    const mods = await tx
      .select({ moduleKey: tenantModules.moduleKey, isEnabled: tenantModules.isEnabled })
      .from(tenantModules)
      .where(eq(tenantModules.tenantId, tenant.id));

    const modSet = new Set(mods.filter((m) => m.isEnabled).map((m) => m.moduleKey));
    if (!modSet.has('venue_banquet') || !modSet.has('public_venue_site')) {
      return null;
    }

    const [site] = await tx
      .select()
      .from(venueWebsites)
      .where(eq(venueWebsites.tenantId, tenant.id))
      .limit(1);

    if (!site) return null;
    if (site.status !== 'PUBLISHED' && !canPreview) return null;

    const rawCfg = canPreview ? site.draftConfig : (site.publishedConfig ?? site.draftConfig);
    if (!rawCfg || Object.keys(rawCfg).length === 0) return null;
    const parsedCfg = websiteConfigSchema.safeParse(rawCfg);
    if (!parsedCfg.success) return null;

    const branches = await tx
      .select({ id: tenantBranches.id, isDefault: tenantBranches.isDefault })
      .from(tenantBranches)
      .where(and(eq(tenantBranches.tenantId, tenant.id), eq(tenantBranches.isActive, true)));
    const defaultBranch = branches.find((b) => b.isDefault) ?? branches[0];
    if (!defaultBranch) return null;

    return {
      tenantId: tenant.id,
      tenantSlug: tenant.slug,
      displayName: tenant.displayName,
      defaultBranchId: defaultBranch.id,
      complianceMode: tenant.complianceMode,
      noindex: site.noindex || tenant.complianceMode === 'DEMO',
      isPreview: canPreview && site.status !== 'PUBLISHED',
      status: site.status,
      config: parsedCfg.data,
    };
  });
}

function mapPublicHall(row: typeof venueHalls.$inferSelect): PublicHallDto {
  const facilities = Array.isArray(row.facilities) ? row.facilities : [];
  const lowerFac = facilities.map((f) => f.toLowerCase());
  return {
    id: row.id,
    slug: row.publicSlug || slugifyHall(row.name, row.code),
    name: row.name,
    description: row.description,
    summary: row.publicSummary,
    minCapacity: row.minCapacity,
    maxCapacity: row.maxCapacity,
    seatingCapacity: row.seatingCapacity,
    floatingCapacity: row.floatingCapacity,
    parkingCapacity: row.parkingCapacity,
    parkingInfo: row.parkingInfo,
    facilities,
    highlights: Array.isArray(row.publicHighlights) ? row.publicHighlights : [],
    photoUrls: Array.isArray(row.photoUrls) ? row.photoUrls : [],
    supportedShifts: Array.isArray(row.supportedShifts)
      ? row.supportedShifts
      : ['MORNING', 'DAY', 'EVENING', 'FULL_DAY'],
    showBaseRentPublic: row.showBaseRentPublic,
    baseRentPaisa: row.showBaseRentPublic ? row.baseRentPaisa.toString() : null,
    acAvailable:
      row.acChargePaisa > 0n || lowerFac.some((f) => f.includes('ac') || f.includes('air')),
    generatorAvailable:
      row.generatorChargePaisa > 0n || lowerFac.some((f) => f.includes('generator') || f.includes('backup')),
  };
}

export async function getPublicHalls(venue: ResolvedPublicVenue): Promise<PublicHallDto[]> {
  return withPublicTenantTx(venue.tenantId, async (tx) => {
    const rows = await tx
      .select()
      .from(venueHalls)
      .where(
        and(
          eq(venueHalls.tenantId, venue.tenantId),
          eq(venueHalls.isActive, true),
          eq(venueHalls.isPublic, true),
          isNull(venueHalls.archivedAt),
        ),
      )
      .orderBy(asc(venueHalls.maxCapacity));
    return rows.map(mapPublicHall);
  });
}

export async function getPublicHallBySlug(
  venue: ResolvedPublicVenue,
  hallSlug: string,
): Promise<PublicHallDto | null> {
  const halls = await getPublicHalls(venue);
  return halls.find((h) => h.slug === hallSlug.trim().toLowerCase()) ?? null;
}

export async function getPublicPackages(venue: ResolvedPublicVenue): Promise<PublicPackageDto[]> {
  return withPublicTenantTx(venue.tenantId, async (tx) => {
    const pkgs = await tx
      .select()
      .from(venuePackages)
      .where(
        and(
          eq(venuePackages.tenantId, venue.tenantId),
          eq(venuePackages.isActive, true),
          eq(venuePackages.isPublic, true),
        ),
      )
      .orderBy(asc(venuePackages.publicSortOrder), asc(venuePackages.name));

    const vers = await tx
      .select()
      .from(venuePackageVersions)
      .where(
        and(
          eq(venuePackageVersions.tenantId, venue.tenantId),
          eq(venuePackageVersions.isPublic, true),
        ),
      );

    const out: PublicPackageDto[] = [];
    for (const p of pkgs) {
      const latest = vers
        .filter((v) => v.packageId === p.id)
        .sort((a, b) => b.versionNo - a.versionNo)[0];
      if (!latest) continue;

      const grouped = new Map<string, Array<{ name: string; isVeg: boolean }>>();
      for (const item of latest.includedMenuSnapshot ?? []) {
        const cat = String(item.category ?? 'CUSTOM');
        const name = String(item.name ?? '').trim();
        if (!name) continue;
        const list = grouped.get(cat) ?? [];
        list.push({ name, isVeg: Boolean(item.isVeg ?? true) });
        grouped.set(cat, list);
      }

      out.push({
        id: p.id,
        versionId: latest.id,
        tier: p.tier,
        name: p.name,
        description: p.description,
        perPlatePricePaisa: latest.perPlatePricePaisa.toString(),
        minGuests: latest.minGuests,
        includedServices: Array.isArray(latest.includedServices) ? latest.includedServices : [],
        conditions: p.publicConditions,
        menuSections: Array.from(grouped.entries()).map(([category, items]) => ({
          category,
          items,
        })),
      });
    }
    return out;
  });
}

export async function getPublicAddons(venue: ResolvedPublicVenue): Promise<PublicAddonDto[]> {
  return withPublicTenantTx(venue.tenantId, async (tx) => {
    const rows = await tx
      .select({
        id: catalogItems.id,
        name: catalogItems.name,
        publicDescription: catalogItems.publicDescription,
        description: catalogItems.description,
        pricingMethod: catalogItems.pricingMethod,
        unit: catalogItems.unit,
        sellingPricePaisa: catalogItems.sellingPricePaisa,
      })
      .from(catalogItems)
      .where(
        and(
          eq(catalogItems.tenantId, venue.tenantId),
          eq(catalogItems.isActive, true),
          eq(catalogItems.isVenueAddon, true),
          eq(catalogItems.isPublicAddon, true),
          isNull(catalogItems.archivedAt),
        ),
      )
      .orderBy(asc(catalogItems.name));

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.publicDescription ?? r.description,
      pricingMethod: r.pricingMethod,
      unit: r.unit,
      pricePaisa: r.sellingPricePaisa.toString(),
    }));
  });
}

export async function getPublicGallery(
  venue: ResolvedPublicVenue,
  category?: GalleryCategory,
): Promise<PublicGalleryItemDto[]> {
  return withPublicTenantTx(venue.tenantId, async (tx) => {
    const conds = [
      eq(venueGalleryItems.tenantId, venue.tenantId),
      eq(venueGalleryItems.isPublished, true),
    ];
    if (category) conds.push(eq(venueGalleryItems.category, category));

    const rows = await tx
      .select()
      .from(venueGalleryItems)
      .where(and(...conds))
      .orderBy(asc(venueGalleryItems.sortOrder));

    return rows.map((g) => ({
      id: g.id,
      category: g.category,
      title: g.title,
      caption: g.caption,
      altText: g.altText,
      imageUrl: g.imageUrl,
      isFeatured: g.isFeatured,
    }));
  });
}

export async function getPublicVenueOverview(venue: ResolvedPublicVenue) {
  const [halls, packages, addons, gallery] = await Promise.all([
    getPublicHalls(venue),
    getPublicPackages(venue),
    getPublicAddons(venue),
    getPublicGallery(venue),
  ]);
  return {
    venue,
    halls,
    packages,
    addons,
    featuredGallery: gallery.filter((g) => g.isFeatured).slice(0, 6),
    galleryCount: gallery.length,
  };
}

/**
 * Privacy-safe live public availability check.
 * Checks BOTH `venue_hall_allocations` and `venue_reservations` using full setup/cleanup buffer intervals.
 * Releases expired tentative holds transactionally before evaluating availability.
 * NEVER exposes customer names, booking codes, event titles, hold status, or maintenance reasons.
 */
export async function checkPublicAvailability(
  venue: ResolvedPublicVenue,
  input: {
    dateAd: string;
    shift: 'MORNING' | 'DAY' | 'EVENING' | 'FULL_DAY';
    guestCount?: number;
    preferredHallId?: string | null;
  },
) {
  const todayAd = formatAdIso(getNepalAdParts(new Date()));
  const maxDays = venue.config.inquirySettings.maxAvailabilityDaysAhead;
  const maxDateAd = addDaysAd(todayAd, maxDays);

  if (input.dateAd < todayAd || input.dateAd > maxDateAd) {
    throw new Error(`Please select a date between ${todayAd} and ${maxDateAd}.`);
  }

  const dateBs = formatBsIso(adToBs(input.dateAd));
  const guests = Math.max(0, Math.min(5000, Math.floor(input.guestCount ?? 0)));

  return withPublicTenantTx(venue.tenantId, async (tx, client) => {
    await expireStaleHoldsTx(client, venue.tenantId);

    const hallRows = await tx
      .select()
      .from(venueHalls)
      .where(
        and(
          eq(venueHalls.tenantId, venue.tenantId),
          eq(venueHalls.isActive, true),
          eq(venueHalls.isPublic, true),
          isNull(venueHalls.archivedAt),
        ),
      )
      .orderBy(asc(venueHalls.maxCapacity));

    const results: Array<{
      id: string;
      slug: string;
      name: string;
      minCapacity: number;
      maxCapacity: number;
      seatingCapacity: number | null;
      parkingCapacity: number | null;
      status: 'AVAILABLE' | 'UNAVAILABLE';
      capacityFit: boolean;
      isPreferred: boolean;
    }> = [];

    for (const h of hallRows) {
      const shiftTimes = await resolveShiftTimesTx(tx, venue.tenantId, h.branchId, input.shift);
      const { blockedRange } = buildEventIntervals({
        startDateAd: input.dateAd,
        startTime: shiftTimes.start,
        endTime: shiftTimes.end,
        spansNextDay: shiftTimes.spansNextDay,
        setupBufferMinutes: h.setupBufferMinutes,
        cleanupBufferMinutes: h.cleanupBufferMinutes,
      });

      const conflictRes = await client.query<{ exists_flag: number }>(
        `SELECT 1 AS exists_flag
         FROM (
           SELECT a.hall_id, a.blocked_range
           FROM venue_hall_allocations a
           WHERE a.tenant_id = $1 AND a.hall_id = $2 AND a.is_active = TRUE
           UNION ALL
           SELECT r.hall_id, r.blocked_range
           FROM venue_reservations r
           WHERE r.tenant_id = $1 AND r.hall_id = $2
             AND r.status IN ('CONFIRMED', 'TENTATIVE_HOLD', 'IN_PROGRESS', 'MAINTENANCE_BLOCK')
         ) active_blocks
         WHERE active_blocks.blocked_range && $3::tstzrange
         LIMIT 1`,
        [venue.tenantId, h.id, blockedRange],
      );

      const isAvailable = conflictRes.rows.length === 0;
      const capacityFit = guests === 0 ? true : guests <= h.maxCapacity;

      results.push({
        id: h.id,
        slug: h.publicSlug || slugifyHall(h.name, h.code),
        name: h.name,
        minCapacity: h.minCapacity,
        maxCapacity: h.maxCapacity,
        seatingCapacity: h.seatingCapacity,
        parkingCapacity: h.parkingCapacity,
        status: isAvailable ? 'AVAILABLE' : 'UNAVAILABLE',
        capacityFit,
        isPreferred: Boolean(input.preferredHallId && input.preferredHallId === h.id),
      });
    }

    const preferredUnavailable = results.some((r) => r.isPreferred && r.status === 'UNAVAILABLE');
    const alternativeHalls = results.filter(
      (r) => !r.isPreferred && r.status === 'AVAILABLE' && r.capacityFit,
    );

    return {
      dateAd: input.dateAd,
      dateBs,
      shift: input.shift,
      guestCount: guests,
      halls: results,
      preferredUnavailable,
      alternativeHalls,
      disclaimer:
        'Live availability is indicative only and subject to final confirmation by the venue team. Checking availability does not hold or reserve a date.',
    };
  });
}

export interface PublicEstimateResult {
  eventType: string;
  guestCount: number;
  billableGuests: number;
  minGuestsEnforced: boolean;
  hall: { id: string; name: string; baseRentIncluded: boolean; baseRentPaisa: string } | null;
  package: {
    id: string;
    versionId: string;
    name: string;
    tier: string;
    perPlatePricePaisa: string;
    minGuests: number;
  };
  foodSubtotalPaisa: string;
  addons: Array<{
    id: string;
    name: string;
    pricingMethod: string;
    unitPricePaisa: string;
    quantity: number;
    lineTotalPaisa: string;
  }>;
  addonsSubtotalPaisa: string;
  hallRentalPaisa: string;
  subtotalExclTaxPaisa: string;
  vatRateBps: number;
  estimatedVatPaisa: string;
  showEstimatedVat: boolean;
  estimatedTotalPaisa: string;
  taxDisclosureNote: string;
  disclaimer: string;
}

/**
 * Server-authoritative cost estimator using BigInt paisa arithmetic.
 * Strictly ignores any client-supplied price fields and rejects unpublished or cross-tenant IDs.
 */
export async function calculatePublicEstimate(
  venue: ResolvedPublicVenue,
  input: {
    eventType?: string;
    guestCount: number;
    hallId?: string | null;
    packageId: string;
    packageVersionId?: string | null;
    addons?: Array<{ id: string; quantity?: number }>;
  },
): Promise<PublicEstimateResult> {
  const safeGuests = Math.floor(input.guestCount);
  if (!Number.isFinite(safeGuests) || safeGuests < 1 || safeGuests > 5000) {
    throw new Error('Guest count must be between 1 and 5,000.');
  }

  return withPublicTenantTx(venue.tenantId, async (tx) => {
    const [pkg] = await tx
      .select()
      .from(venuePackages)
      .where(
        and(
          eq(venuePackages.id, input.packageId),
          eq(venuePackages.tenantId, venue.tenantId),
          eq(venuePackages.isActive, true),
          eq(venuePackages.isPublic, true),
        ),
      )
      .limit(1);
    if (!pkg) {
      throw new Error('Selected package is not available.');
    }

    const vers = await tx
      .select()
      .from(venuePackageVersions)
      .where(
        and(
          eq(venuePackageVersions.tenantId, venue.tenantId),
          eq(venuePackageVersions.packageId, pkg.id),
          eq(venuePackageVersions.isPublic, true),
        ),
      );

    const version = input.packageVersionId
      ? vers.find((v) => v.id === input.packageVersionId)
      : vers.sort((a, b) => b.versionNo - a.versionNo)[0];
    if (!version) {
      throw new Error('Selected package version is not published.');
    }

    let hallInfo: PublicEstimateResult['hall'] = null;
    let hallRentalPaisa = 0n;
    if (input.hallId) {
      const [h] = await tx
        .select()
        .from(venueHalls)
        .where(
          and(
            eq(venueHalls.id, input.hallId),
            eq(venueHalls.tenantId, venue.tenantId),
            eq(venueHalls.isActive, true),
            eq(venueHalls.isPublic, true),
            isNull(venueHalls.archivedAt),
          ),
        )
        .limit(1);
      if (!h) {
        throw new Error('Selected hall is not available.');
      }
      const includeRent = h.showBaseRentPublic && h.baseRentPaisa > 0n;
      hallRentalPaisa = includeRent ? h.baseRentPaisa : 0n;
      hallInfo = {
        id: h.id,
        name: h.name,
        baseRentIncluded: includeRent,
        baseRentPaisa: hallRentalPaisa.toString(),
      };
    }

    const billableGuests = Math.max(safeGuests, version.minGuests);
    const minGuestsEnforced = safeGuests < version.minGuests;
    const foodSubtotalPaisa = BigInt(billableGuests) * version.perPlatePricePaisa;

    const requestedAddons = input.addons ?? [];
    const addonOut: PublicEstimateResult['addons'] = [];
    let addonsSubtotalPaisa = 0n;

    if (requestedAddons.length > 0) {
      const pubAddons = await tx
        .select()
        .from(catalogItems)
        .where(
          and(
            eq(catalogItems.tenantId, venue.tenantId),
            eq(catalogItems.isActive, true),
            eq(catalogItems.isVenueAddon, true),
            eq(catalogItems.isPublicAddon, true),
            isNull(catalogItems.archivedAt),
          ),
        );
      const addonMap = new Map(pubAddons.map((a) => [a.id, a]));
      const seen = new Set<string>();

      for (const req of requestedAddons.slice(0, 20)) {
        if (seen.has(req.id)) continue;
        seen.add(req.id);
        const item = addonMap.get(req.id);
        if (!item) {
          throw new Error('One or more selected add-ons are not available.');
        }
        let qty = 1;
        if (item.pricingMethod === 'PER_GUEST' || item.pricingMethod === 'PER_PLATE') {
          qty = billableGuests;
        } else if (item.pricingMethod === 'PER_HOUR' || item.pricingMethod === 'PER_QUANTITY') {
          qty = Math.max(1, Math.min(24, Math.floor(req.quantity ?? 1)));
        }
        const lineTotal = BigInt(qty) * item.sellingPricePaisa;
        addonsSubtotalPaisa += lineTotal;
        addonOut.push({
          id: item.id,
          name: item.name,
          pricingMethod: item.pricingMethod,
          unitPricePaisa: item.sellingPricePaisa.toString(),
          quantity: qty,
          lineTotalPaisa: lineTotal.toString(),
        });
      }
    }

    const subtotalExclTaxPaisa = foodSubtotalPaisa + addonsSubtotalPaisa + hallRentalPaisa;
    const vatRateBps = venue.config.inquirySettings.showEstimatedVat
      ? venue.config.inquirySettings.estimateVatRateBps
      : 0;
    const estimatedVatPaisa =
      vatRateBps > 0 ? roundHalfUpDiv(subtotalExclTaxPaisa * BigInt(vatRateBps), 10000n) : 0n;
    const estimatedTotalPaisa = subtotalExclTaxPaisa + estimatedVatPaisa;

    return {
      eventType: sanitizePlainText(input.eventType ?? 'WEDDING', 40).toUpperCase() || 'WEDDING',
      guestCount: safeGuests,
      billableGuests,
      minGuestsEnforced,
      hall: hallInfo,
      package: {
        id: pkg.id,
        versionId: version.id,
        name: pkg.name,
        tier: pkg.tier,
        perPlatePricePaisa: version.perPlatePricePaisa.toString(),
        minGuests: version.minGuests,
      },
      foodSubtotalPaisa: foodSubtotalPaisa.toString(),
      addons: addonOut,
      addonsSubtotalPaisa: addonsSubtotalPaisa.toString(),
      hallRentalPaisa: hallRentalPaisa.toString(),
      subtotalExclTaxPaisa: subtotalExclTaxPaisa.toString(),
      vatRateBps,
      estimatedVatPaisa: estimatedVatPaisa.toString(),
      showEstimatedVat: venue.config.inquirySettings.showEstimatedVat,
      estimatedTotalPaisa: estimatedTotalPaisa.toString(),
      taxDisclosureNote: venue.config.inquirySettings.taxDisclosureNote,
      disclaimer:
        'Estimate only — does not constitute a tax invoice, payment obligation, or confirmed reservation.',
    };
  });
}

function makePublicReference(): string {
  const token = crypto.randomBytes(3).toString('hex').toUpperCase();
  const bsYear = getNepalAdParts(new Date()).year + 57;
  return `INQ-${bsYear}-${token}`;
}

/**
 * Submits an anonymous public inquiry directly into DX Ledger's existing `venue_inquiries` CRM.
 * - Never reveals whether the phone/customer already exists in the private CRM.
 * - Never creates confirmed reservations, invoices, or payments.
 * - Deduplicates repeated retries via `idempotencyKey`.
 * - Fires an urgent in-app notification for authorized venue staff.
 */
export async function submitPublicVenueInquiry(
  venue: ResolvedPublicVenue,
  input: {
    contactName: string;
    phone: string;
    email?: string | null;
    preferredContactMethod?: string | null;
    eventType: string;
    preferredDateAd?: string | null;
    preferredShift?: string | null;
    interestedHallId?: string | null;
    estimatedGuests?: number | null;
    budgetNote?: string | null;
    selectedPackageId?: string | null;
    selectedPackageVersionId?: string | null;
    selectedAddons?: Array<{ id: string; quantity?: number }>;
    notes?: string | null;
    privacyAccepted: boolean;
    idempotencyKey?: string | null;
    websiteHoneypot?: string | null;
  },
  meta?: { ipAddress?: string | null },
) {
  if (input.websiteHoneypot && input.websiteHoneypot.trim().length > 0) {
    throw new Error('Submission rejected.');
  }
  if (!input.privacyAccepted) {
    throw new Error('Please acknowledge the privacy notice before submitting.');
  }

  const contactName = sanitizePlainText(input.contactName, 120);
  const phone = normalizePhone(input.phone);
  if (contactName.length < 2) throw new Error('Please enter your full name.');
  if (phone.length < 7 || phone.length > 15) throw new Error('Please enter a valid phone number.');

  const email = input.email ? sanitizePlainText(input.email, 160) : null;
  const eventType = sanitizePlainText(input.eventType, 40).toUpperCase() || 'WEDDING';
  const notes = sanitizePlainText(input.notes, 1200) || null;
  const budgetNote = sanitizePlainText(input.budgetNote, 120) || null;
  const preferredContactMethod = sanitizePlainText(input.preferredContactMethod ?? 'PHONE', 24);
  const idemKey = input.idempotencyKey ? sanitizePlainText(input.idempotencyKey, 80) : null;

  let estimateSnapshot: PublicEstimateResult | null = null;
  if (input.selectedPackageId && input.estimatedGuests && input.estimatedGuests >= 1) {
    estimateSnapshot = await calculatePublicEstimate(venue, {
      eventType,
      guestCount: input.estimatedGuests,
      hallId: input.interestedHallId ?? null,
      packageId: input.selectedPackageId,
      packageVersionId: input.selectedPackageVersionId ?? null,
      addons: input.selectedAddons ?? [],
    });
  }

  return withPublicTenantTx(venue.tenantId, async (tx) => {
    // Idempotent retry check
    if (idemKey) {
      const [existing] = await tx
        .select({
          id: venueInquiries.id,
          publicReference: venueInquiries.publicReference,
        })
        .from(venueInquiries)
        .where(
          and(
            eq(venueInquiries.tenantId, venue.tenantId),
            eq(venueInquiries.idempotencyKey, idemKey),
          ),
        )
        .limit(1);
      if (existing) {
        return {
          deduplicated: true,
          publicReference: existing.publicReference ?? 'INQ-RECEIVED',
          message:
            'Thank you. Your inquiry has already been received and our team will contact you shortly.',
        };
      }
    }

    // Validate preferred hall belongs to this tenant and is public if provided
    let hallId: string | null = null;
    if (input.interestedHallId) {
      const [h] = await tx
        .select({ id: venueHalls.id })
        .from(venueHalls)
        .where(
          and(
            eq(venueHalls.id, input.interestedHallId),
            eq(venueHalls.tenantId, venue.tenantId),
            eq(venueHalls.isActive, true),
            eq(venueHalls.isPublic, true),
            isNull(venueHalls.archivedAt),
          ),
        )
        .limit(1);
      hallId = h?.id ?? null;
    }

    const preferredDateAd =
      input.preferredDateAd && /^\d{4}-\d{2}-\d{2}$/.test(input.preferredDateAd)
        ? input.preferredDateAd
        : null;
    const preferredDateBs = preferredDateAd ? formatBsIso(adToBs(preferredDateAd)) : null;
    const publicReference = makePublicReference();

    const combinedNotes = [
      notes,
      budgetNote ? `Indicated budget: ${budgetNote}` : null,
      estimateSnapshot
        ? `Website estimate (${estimateSnapshot.package.name}, ${estimateSnapshot.billableGuests} guests): NPR ${formatNpr(BigInt(estimateSnapshot.estimatedTotalPaisa))}`
        : null,
    ]
      .filter(Boolean)
      .join('\n');

    const [created] = await tx
      .insert(venueInquiries)
      .values({
        tenantId: venue.tenantId,
        branchId: venue.defaultBranchId,
        contactName,
        phone,
        email: email || null,
        eventType,
        stage: 'INQUIRY',
        source: 'WEBSITE',
        preferredDateAd,
        preferredDateBs,
        preferredShift: input.preferredShift || null,
        interestedHallId: hallId,
        estimatedGuests: input.estimatedGuests ?? null,
        estimatedValuePaisa: estimateSnapshot ? BigInt(estimateSnapshot.estimatedTotalPaisa) : null,
        notes: combinedNotes || null,
        publicReference,
        idempotencyKey: idemKey,
        selectedPackageId: estimateSnapshot?.package.id ?? null,
        selectedPackageVersionId: estimateSnapshot?.package.versionId ?? null,
        selectedAddonsJson: (estimateSnapshot?.addons ?? []).map((a) => ({
          id: a.id,
          name: a.name,
          quantity: a.quantity,
        })),
        estimateSnapshot: estimateSnapshot as unknown as Record<string, unknown> | null,
        preferredContactMethod,
        privacyAcceptedAt: new Date(),
        activityLog: [
          {
            at: new Date().toISOString(),
            text: `Website inquiry submitted (${publicReference})`,
          },
        ],
      })
      .returning({ id: venueInquiries.id, publicReference: venueInquiries.publicReference });

    // Notify authorized venue staff via existing in-app notification center
    await tx
      .insert(inAppNotifications)
      .values({
        tenantId: venue.tenantId,
        category: 'WEBSITE_INQUIRY',
        title: `New website inquiry: ${contactName}`,
        message: `${eventType}${preferredDateBs ? ` · ${preferredDateBs} BS` : ''}${input.estimatedGuests ? ` · ${input.estimatedGuests} guests` : ''} (${publicReference})`,
        href: '/venue/inquiries',
        severity: 'URGENT',
        dedupeKey: `web-inq:${created!.id}`,
      })
      .onConflictDoNothing();

    await writeAuditLog(tx, {
      tenantId: venue.tenantId,
      actorUserId: null,
      action: 'PUBLIC_WEBSITE_INQUIRY_SUBMITTED',
      entityType: 'venue_inquiry',
      entityId: created!.id,
      metadata: {
        publicReference,
        eventType,
        hasEstimate: Boolean(estimateSnapshot),
        source: 'WEBSITE',
      },
      ipAddress: meta?.ipAddress ?? null,
    });

    return {
      deduplicated: false,
      publicReference: created!.publicReference ?? publicReference,
      message:
        'Thank you for reaching out. Our venue team has received your inquiry and will follow up to confirm availability and prepare a tailored quotation.',
    };
  });
}
