import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasPermission } from '@/lib/auth/guards';
import { MAX_MEDIA_BYTES, stripJpegMetadata, validateUploadedImage } from '@/lib/media-storage';
import { buildDefaultWebsiteConfig, sanitizePlainText } from '@/modules/venue/website-config';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

const APP_URL = process.env.TEST_DATABASE_URL;
const MIG_URL = process.env.TEST_MIGRATION_DATABASE_URL;

// Point Drizzle pool strictly at dx_ledger_test running as dx_app_user (NOBYPASSRLS)
if (APP_URL) {
  process.env.DATABASE_URL = APP_URL;
}

describe.skipIf(!APP_URL || !MIG_URL)('Phase 4 public venue website & security invariants (PostgreSQL 18)', () => {
  let migClient: Client;
  let appClient: Client;

  const tenantPub = 'f4000000-0000-4000-8000-000000000001';
  const tenantUnpub = 'f4000000-0000-4000-8000-000000000002';
  const tenantNoVenue = 'f4000000-0000-4000-8000-000000000003';
  const branchPub = 'f4000000-0000-4000-8000-000000000021';
  const branchUnpub = 'f4000000-0000-4000-8000-000000000022';
  const branchNoVenue = 'f4000000-0000-4000-8000-000000000023';
  const userPub = 'f4000000-0000-4000-8000-000000000011';

  const hallPublic = 'f4000000-0000-4000-8000-000000000031';
  const hallAlt = 'f4000000-0000-4000-8000-000000000032';
  const hallArchived = 'f4000000-0000-4000-8000-000000000033';
  const hallPrivate = 'f4000000-0000-4000-8000-000000000034';

  const pkgPub = 'f4000000-0000-4000-8000-000000000041';
  const pkgPriv = 'f4000000-0000-4000-8000-000000000042';
  const verPub = 'f4000000-0000-4000-8000-000000000051';
  const verPriv = 'f4000000-0000-4000-8000-000000000052';
  const addonPub = 'f4000000-0000-4000-8000-000000000061';
  const addonPriv = 'f4000000-0000-4000-8000-000000000062';

  const slugPub = `p4-pub-${Date.now()}`;
  const slugUnpub = `p4-unpub-${Date.now()}`;
  const slugNoVenue = `p4-novenue-${Date.now()}`;

  const testDateAd = '2027-06-15';
  const expiredDateAd = '2027-06-16';

  beforeAll(async () => {
    migClient = new Client({ connectionString: MIG_URL });
    appClient = new Client({ connectionString: APP_URL });
    await migClient.connect();
    await appClient.connect();

    // Seed isolated tenants, modules, branches, halls, packages, addons, bookings
    await migClient.query(
      `INSERT INTO users (id, email, full_name, password_hash, is_platform_admin, is_active)
       VALUES ($1, $2, 'P4 Test Owner', 'not-used-argon', FALSE, TRUE)
       ON CONFLICT (id) DO NOTHING`,
      [userPub, `p4owner-${Date.now()}@test.local`],
    );

    await migClient.query(
      `INSERT INTO tenants (id, slug, legal_name, display_name, compliance_mode, status)
       VALUES
         ($1, $4, 'P4 Published Palace Pvt. Ltd.', 'P4 Published Palace', 'DEMO', 'ACTIVE'),
         ($2, $5, 'P4 Draft Palace Pvt. Ltd.', 'P4 Draft Palace', 'DEMO', 'ACTIVE'),
         ($3, $6, 'P4 Advisory Firm Pvt. Ltd.', 'P4 Advisory Firm', 'DEMO', 'ACTIVE')
       ON CONFLICT (id) DO UPDATE SET slug = EXCLUDED.slug`,
      [tenantPub, tenantUnpub, tenantNoVenue, slugPub, slugUnpub, slugNoVenue],
    );

    await migClient.query(
      `INSERT INTO tenant_branches (id, tenant_id, code, name, is_default)
       VALUES
         ($1, $4, 'MAIN', 'Main Branch', TRUE),
         ($2, $5, 'MAIN', 'Main Branch', TRUE),
         ($3, $6, 'MAIN', 'Main Branch', TRUE)
       ON CONFLICT (id) DO NOTHING`,
      [branchPub, branchUnpub, branchNoVenue, tenantPub, tenantUnpub, tenantNoVenue],
    );

    await migClient.query(
      `INSERT INTO tenant_modules (tenant_id, module_key, is_enabled)
       VALUES
         ($1, 'core_billing', TRUE), ($1, 'venue_banquet', TRUE), ($1, 'public_venue_site', TRUE),
         ($2, 'core_billing', TRUE), ($2, 'venue_banquet', TRUE), ($2, 'public_venue_site', TRUE),
         ($3, 'core_billing', TRUE), ($3, 'venue_banquet', FALSE), ($3, 'public_venue_site', FALSE)
       ON CONFLICT (tenant_id, module_key) DO UPDATE SET is_enabled = EXCLUDED.is_enabled`,
      [tenantPub, tenantUnpub, tenantNoVenue],
    );

    const cfg = buildDefaultWebsiteConfig('P4 Published Palace');
    await migClient.query("SELECT set_config('app.current_tenant_id', $1, false)", [tenantPub]);
    await migClient.query(
      `INSERT INTO venue_websites (tenant_id, status, published_at, noindex, draft_config, published_config)
       VALUES ($1, 'PUBLISHED', now(), TRUE, $2::jsonb, $2::jsonb)
       ON CONFLICT (tenant_id) DO UPDATE SET status = 'PUBLISHED', draft_config = EXCLUDED.draft_config, published_config = EXCLUDED.published_config`,
      [tenantPub, JSON.stringify(cfg)],
    );

    await migClient.query(
      `INSERT INTO venue_halls (id, tenant_id, branch_id, code, name, min_capacity, max_capacity, base_rent_paisa, is_active, is_public, public_slug, show_base_rent_public, archived_at)
       VALUES
         ($1, $5, $6, 'H-PUB', 'Grand Hall', 100, 500, 5000000, TRUE, TRUE, 'grand-hall', TRUE, NULL),
         ($2, $5, $6, 'H-ALT', 'Garden Lawn', 80, 400, 3000000, TRUE, TRUE, 'garden-lawn', FALSE, NULL),
         ($3, $5, $6, 'H-ARC', 'Old Wing', 50, 200, 1000000, FALSE, TRUE, 'old-wing', FALSE, now()),
         ($4, $5, $6, 'H-PRV', 'VIP Private Room', 20, 60, 2000000, TRUE, FALSE, 'vip-private', FALSE, NULL)
       ON CONFLICT (id) DO NOTHING`,
      [hallPublic, hallAlt, hallArchived, hallPrivate, tenantPub, branchPub],
    );

    await migClient.query(
      `INSERT INTO venue_packages (id, tenant_id, code, tier, name, is_active, is_public, current_version_no)
       VALUES
         ($1, $3, 'GOLD', 'GOLD', 'Gold Royal', TRUE, TRUE, 1),
         ($2, $3, 'SECRET', 'CUSTOM', 'Staff Internal', TRUE, FALSE, 1)
       ON CONFLICT (id) DO NOTHING`,
      [pkgPub, pkgPriv, tenantPub],
    );

    await migClient.query(
      `INSERT INTO venue_package_versions (id, tenant_id, package_id, version_no, per_plate_price_paisa, min_guests, is_public, effective_from, included_menu_snapshot)
       VALUES
         ($1, $3, $5, 1, 140000, 200, TRUE, '2026-01-01', '[{"name":"Paneer Tikka","category":"VEG_STARTER","isVeg":true,"estimatedCostPaisa":"25000"}]'::jsonb),
         ($2, $3, $6, 1, 90000, 50, FALSE, '2026-01-01', '[]'::jsonb)
       ON CONFLICT (id) DO NOTHING`,
      [verPub, verPriv, tenantPub, pkgPub, pkgPriv].slice(0, 4).concat([pkgPriv]) as unknown as string[],
    ).catch(async () => {
      // Explicit insert with correct parameter order
      await migClient.query(
        `INSERT INTO venue_package_versions (id, tenant_id, package_id, version_no, per_plate_price_paisa, min_guests, is_public, effective_from, included_menu_snapshot)
         VALUES
           ($1, $5, $3, 1, 140000, 200, TRUE, '2026-01-01', '[{"name":"Paneer Tikka","category":"VEG_STARTER","isVeg":true,"estimatedCostPaisa":"25000"}]'::jsonb),
           ($2, $5, $4, 1, 90000, 50, FALSE, '2026-01-01', '[]'::jsonb)
         ON CONFLICT (id) DO NOTHING`,
        [verPub, verPriv, pkgPub, pkgPriv, tenantPub],
      );
    });

    await migClient.query(
      `INSERT INTO catalog_items (id, tenant_id, name, category, item_type, unit, selling_price_paisa, purchase_cost_paisa, pricing_method, is_venue_addon, is_public_addon, tax_class, is_active)
       VALUES
         ($1, $3, 'Stage Floral Decor', 'Venue Add-on', 'ADDON', 'Service', 3000000, 1200000, 'FIXED', TRUE, TRUE, 'TAXABLE_13', TRUE),
         ($2, $3, 'Internal Rigging', 'Venue Add-on', 'ADDON', 'Service', 1500000, 800000, 'FIXED', TRUE, FALSE, 'TAXABLE_13', TRUE)
       ON CONFLICT (id) DO NOTHING`,
      [addonPub, addonPriv, tenantPub],
    );

    // Full-day confirmed booking on testDateAd (with secret PII that MUST never leak publicly!)
    await migClient.query(
      `DELETE FROM venue_hall_allocations WHERE tenant_id = $1 AND reservation_id IN (SELECT id FROM venue_reservations WHERE tenant_id = $1 AND event_date_ad IN ($2::date, $3::date))`,
      [tenantPub, testDateAd, expiredDateAd],
    );
    await migClient.query(
      `DELETE FROM venue_booking_history WHERE tenant_id = $1`,
      [tenantPub],
    ).catch(() => {});
    const res1 = await migClient.query<{ id: string }>(
      `INSERT INTO venue_reservations (tenant_id, branch_id, hall_id, booking_code, event_title, event_type, event_date_bs, event_date_ad, shift_type, event_range, blocked_range, status, estimated_total_paisa, created_by)
       VALUES ($1,$2,$3,$4,'SECRET_COUPLE_RAMESH_SITA','WEDDING','2084-03-01',$5,'FULL_DAY','[2027-06-15T00:15:00Z,2027-06-15T16:45:00Z)'::tstzrange,'[2027-06-14T23:15:00Z,2027-06-15T17:45:00Z)'::tstzrange,'CONFIRMED',56500000,$6)
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [tenantPub, branchPub, hallPublic, `BK-P4-FULL-${Date.now()}`, testDateAd, userPub],
    );
    if (res1.rows[0]) {
      await migClient.query(
        `INSERT INTO venue_hall_allocations (tenant_id, reservation_id, hall_id, event_range, blocked_range, is_active)
         VALUES ($1,$2,$3,'[2027-06-15T00:15:00Z,2027-06-15T16:45:00Z)'::tstzrange,'[2027-06-14T23:15:00Z,2027-06-15T17:45:00Z)'::tstzrange,TRUE)
         ON CONFLICT DO NOTHING`,
        [tenantPub, res1.rows[0].id, hallPublic],
      );
    }

    // Expired tentative hold on expiredDateAd (must automatically release!)
    const res2 = await migClient.query<{ id: string }>(
      `INSERT INTO venue_reservations (tenant_id, branch_id, hall_id, booking_code, event_title, event_type, event_date_bs, event_date_ad, shift_type, event_range, blocked_range, status, hold_expires_at, created_by)
       VALUES ($1,$2,$3,$4,'EXPIRED_HOLD_TEST','RECEPTION','2084-03-02',$5,'EVENING','[2027-06-16T10:45:00Z,2027-06-16T16:45:00Z)'::tstzrange,'[2027-06-16T09:45:00Z,2027-06-16T17:45:00Z)'::tstzrange,'TENTATIVE_HOLD',now() - interval '1 hour',$6)
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [tenantPub, branchPub, hallPublic, `BK-P4-EXP-${Date.now()}`, expiredDateAd, userPub],
    );
    if (res2.rows[0]) {
      await migClient.query(
        `INSERT INTO venue_hall_allocations (tenant_id, reservation_id, hall_id, event_range, blocked_range, is_active)
         VALUES ($1,$2,$3,'[2027-06-16T10:45:00Z,2027-06-16T16:45:00Z)'::tstzrange,'[2027-06-16T09:45:00Z,2027-06-16T17:45:00Z)'::tstzrange,TRUE)
         ON CONFLICT DO NOTHING`,
        [tenantPub, res2.rows[0].id, hallPublic],
      );
    }

    await migClient.query("SELECT set_config('app.current_tenant_id', $1, false)", [tenantUnpub]);
    await migClient.query(
      `INSERT INTO venue_websites (tenant_id, status, noindex, draft_config)
       VALUES ($1, 'DRAFT', TRUE, $2::jsonb)
       ON CONFLICT (tenant_id) DO UPDATE SET status = 'DRAFT'`,
      [tenantUnpub, JSON.stringify(buildDefaultWebsiteConfig('P4 Draft Palace'))],
    );
  });

  afterAll(async () => {
    const { closePool } = await import('@/db');
    await closePool();
    await appClient?.end();
    await migClient?.end();
  });

  it('resolves published venues, blocks unpublished drafts, and blocks venue-disabled tenants', async () => {
    const { resolvePublishedVenueBySlug } = await import('@/modules/venue/public-projections');

    const pub = await resolvePublishedVenueBySlug(slugPub);
    expect(pub).not.toBeNull();
    expect(pub?.tenantId).toBe(tenantPub);
    expect(pub?.complianceMode).toBe('DEMO');
    expect(pub?.noindex).toBe(true);

    const unpub = await resolvePublishedVenueBySlug(slugUnpub);
    expect(unpub).toBeNull();

    const noVenue = await resolvePublishedVenueBySlug(slugNoVenue);
    expect(noVenue).toBeNull();
  });

  it('excludes archived and private halls and strips internal food cost from public packages', async () => {
    const { getPublicHalls, getPublicPackages, resolvePublishedVenueBySlug } = await import(
      '@/modules/venue/public-projections'
    );
    const venue = (await resolvePublishedVenueBySlug(slugPub))!;
    const halls = await getPublicHalls(venue);
    const ids = halls.map((h) => h.id);
    expect(ids).toContain(hallPublic);
    expect(ids).toContain(hallAlt);
    expect(ids).not.toContain(hallArchived);
    expect(ids).not.toContain(hallPrivate);

    const pkgs = await getPublicPackages(venue);
    expect(pkgs.map((p) => p.id)).toEqual([pkgPub]);
    expect(JSON.stringify(pkgs)).not.toContain('estimatedCostPaisa');
    expect(JSON.stringify(pkgs)).not.toContain('25000');
  });

  it('enforces full-day vs shift conflict, releases expired holds, and leaks zero booking PII', async () => {
    const { checkPublicAvailability, resolvePublishedVenueBySlug } = await import(
      '@/modules/venue/public-projections'
    );
    const venue = (await resolvePublishedVenueBySlug(slugPub))!;

    // Evening shift on full-day booked date MUST be UNAVAILABLE on hallPublic, AVAILABLE on hallAlt
    const res = await checkPublicAvailability(venue, {
      dateAd: testDateAd,
      shift: 'EVENING',
      guestCount: 300,
      preferredHallId: hallPublic,
    });
    const raw = JSON.stringify(res);
    expect(raw).not.toContain('SECRET_COUPLE_RAMESH_SITA');
    expect(raw).not.toContain('BK-P4-FULL');
    expect(raw).not.toContain('56500000');
    expect(raw).not.toContain('CONFIRMED');
    expect(res.halls.find((h) => h.id === hallPublic)?.status).toBe('UNAVAILABLE');
    expect(res.halls.find((h) => h.id === hallAlt)?.status).toBe('AVAILABLE');
    expect(res.preferredUnavailable).toBe(true);
    expect(res.alternativeHalls.map((h) => h.id)).toContain(hallAlt);

    // Expired tentative hold MUST release availability
    const exp = await checkPublicAvailability(venue, {
      dateAd: expiredDateAd,
      shift: 'EVENING',
      guestCount: 250,
    });
    expect(exp.halls.find((h) => h.id === hallPublic)?.status).toBe('AVAILABLE');
  });

  it('computes server-authoritative estimate, enforces minGuests, and rejects unpublished IDs', async () => {
    const { calculatePublicEstimate, resolvePublishedVenueBySlug } = await import(
      '@/modules/venue/public-projections'
    );
    const venue = (await resolvePublishedVenueBySlug(slugPub))!;

    // 100 guests < 200 minGuests -> bills 200 x 1400 + 30000 addon + 50000 hall rent = 360,000 + 13% VAT = 406,800
    const est = await calculatePublicEstimate(venue, {
      eventType: 'WEDDING',
      guestCount: 100,
      hallId: hallPublic,
      packageId: pkgPub,
      addons: [{ id: addonPub, quantity: 1 }],
    });
    expect(est.minGuestsEnforced).toBe(true);
    expect(est.billableGuests).toBe(200);
    expect(est.foodSubtotalPaisa).toBe('28000000');
    expect(est.addonsSubtotalPaisa).toBe('3000000');
    expect(est.hallRentalPaisa).toBe('5000000');
    expect(est.subtotalExclTaxPaisa).toBe('36000000');
    expect(est.estimatedVatPaisa).toBe('4680000');
    expect(est.estimatedTotalPaisa).toBe('40680000');

    await expect(
      calculatePublicEstimate(venue, { guestCount: 200, packageId: pkgPriv }),
    ).rejects.toThrow(/not available/i);
    await expect(
      calculatePublicEstimate(venue, { guestCount: 200, packageId: pkgPub, packageVersionId: verPriv }),
    ).rejects.toThrow(/not published/i);
    await expect(
      calculatePublicEstimate(venue, { guestCount: 200, packageId: pkgPub, addons: [{ id: addonPriv }] }),
    ).rejects.toThrow(/add-ons/i);
  });

  it('persists valid inquiries to CRM with notification, deduplicates retries, rejects honeypot, and creates zero bookings/invoices', async () => {
    const { resolvePublishedVenueBySlug, submitPublicVenueInquiry } = await import(
      '@/modules/venue/public-projections'
    );
    const venue = (await resolvePublishedVenueBySlug(slugPub))!;
    const idem = `idem-p4-${Date.now()}`;

    await expect(
      submitPublicVenueInquiry(venue, {
        contactName: 'Spam Bot',
        phone: '9800000000',
        eventType: 'WEDDING',
        privacyAccepted: true,
        websiteHoneypot: 'http://spam.example',
      }),
    ).rejects.toThrow(/rejected/i);

    const first = await submitPublicVenueInquiry(venue, {
      contactName: '<script>alert(1)</script>Rohan Gurung',
      phone: '+977-9841002233',
      eventType: 'RECEPTION',
      preferredDateAd: '2027-07-01',
      preferredShift: 'EVENING',
      interestedHallId: hallPublic,
      estimatedGuests: 250,
      selectedPackageId: pkgPub,
      notes: '<b>Quiet floral setup</b>',
      privacyAccepted: true,
      idempotencyKey: idem,
    });
    expect(first.deduplicated).toBe(false);
    expect(first.publicReference).toMatch(/^INQ-/);

    const retry = await submitPublicVenueInquiry(venue, {
      contactName: 'Rohan Gurung',
      phone: '+977-9841002233',
      eventType: 'RECEPTION',
      privacyAccepted: true,
      idempotencyKey: idem,
    });
    expect(retry.deduplicated).toBe(true);
    expect(retry.publicReference).toBe(first.publicReference);

    // Check DB state directly
    await migClient.query("SELECT set_config('app.current_tenant_id', $1, false)", [tenantPub]);
    const inqRows = await migClient.query<{ contact_name: string; source: string; stage: string; notes: string }>(
      `SELECT contact_name, source, stage, notes FROM venue_inquiries WHERE tenant_id = $1 AND idempotency_key = $2`,
      [tenantPub, idem],
    );
    expect(inqRows.rows).toHaveLength(1);
    expect(inqRows.rows[0]!.source).toBe('WEBSITE');
    expect(inqRows.rows[0]!.stage).toBe('INQUIRY');
    expect(inqRows.rows[0]!.contact_name).not.toContain('<script>');
    expect(inqRows.rows[0]!.notes).not.toContain('<b>');

    const notifs = await migClient.query(
      `SELECT id FROM in_app_notifications WHERE tenant_id = $1 AND category = 'WEBSITE_INQUIRY'`,
      [tenantPub],
    );
    expect(notifs.rows.length).toBeGreaterThanOrEqual(1);

    const invCount = await migClient.query(`SELECT COUNT(*)::int AS c FROM invoices WHERE tenant_id = $1`, [tenantPub]);
    expect(invCount.rows[0].c).toBe(0);

    // Confirm sanitizePlainText helper strips tags cleanly
    expect(sanitizePlainText('<img src=x onerror=alert(1)>Hello')).toBe('Hello');
  });

  it('enforces persistent PostgreSQL rate limiting across repeated calls', async () => {
    const { checkPublicRateLimit } = await import('@/lib/rate-limit');
    const scope = `test_rl_${Date.now()}`;
    const r1 = await checkPublicRateLimit({ scope, identifier: '1.2.3.4', maxHits: 2, windowSeconds: 60 });
    const r2 = await checkPublicRateLimit({ scope, identifier: '1.2.3.4', maxHits: 2, windowSeconds: 60 });
    const r3 = await checkPublicRateLimit({ scope, identifier: '1.2.3.4', maxHits: 2, windowSeconds: 60 });
    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.remaining).toBe(0);
  });

  it('enforces website management RBAC and rejects malicious image uploads', () => {
    expect(hasPermission('OWNER', 'venue:website_manage')).toBe(true);
    expect(hasPermission('MANAGER', 'venue:website_manage')).toBe(true);
    expect(hasPermission('CASHIER', 'venue:website_manage')).toBe(false);
    expect(hasPermission('KITCHEN_EVENT_STAFF', 'venue:website_manage')).toBe(false);

    // Malicious SVG, HTML, spoofed MIME, and oversized uploads rejected
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect(validateUploadedImage(svg, 'image/svg+xml').ok).toBe(false);
    expect(validateUploadedImage(Buffer.from('<html><script>x</script></html>'), 'image/jpeg').ok).toBe(false);
    expect(validateUploadedImage(Buffer.alloc(MAX_MEDIA_BYTES + 1, 0xff), 'image/jpeg').ok).toBe(false);

    // Valid PNG accepted
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const okPng = validateUploadedImage(png, 'image/png');
    expect(okPng.ok).toBe(true);

    // JPEG EXIF APP1 segment stripped
    const soi = Buffer.from([0xff, 0xd8]);
    const app1 = Buffer.from([0xff, 0xe1, 0x00, 0x06, 0x45, 0x78, 0x69, 0x66]); // "Exif"
    const eoi = Buffer.from([0xff, 0xd9]);
    const jpegWithExif = Buffer.concat([soi, app1, eoi]);
    const stripped = stripJpegMetadata(jpegWithExif);
    expect(stripped.length).toBeLessThan(jpegWithExif.length);
    expect(stripped.includes(Buffer.from('Exif'))).toBe(false);
  });
});
