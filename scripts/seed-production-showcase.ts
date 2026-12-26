/**
 * Dedicated Production Client Showcase Seeder for DX Ledger (Phase 5).
 *
 * Creates ONLY:
 *   - One isolated fictional showcase workspace: Everest Banquets (`is_showcase_tenant = TRUE`,
 *     `compliance_mode = 'DEMO'`, `regulatory_state = 'DOCUMENT_PREP'`)
 *   - One restricted read-only showcase account: preview@dxcreativestudio.com
 *     (`is_showcase_user = TRUE`, `is_platform_admin = FALSE`, `role = 'MANAGER'`)
 *
 * NEVER creates platform admin accounts, Himalaya Advisory, or real client data.
 * Writes the generated shareable password ONLY to gitignored `DX_LEDGER_PRIVATE_HANDOVER.local.txt`.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { hash } from '@node-rs/argon2';
import { Client } from 'pg';
import { paisaToNepaliWords } from '../src/lib/amount-in-words';
import { adToBs, formatBsIso, getFiscalYearBounds, nepalStartOfDayUtc } from '../src/lib/nepali-date';
import { websiteConfigSchema } from '../src/modules/venue/website-config';

dotenv.config({ path: path.resolve(process.cwd(), '.env.neon.local'), override: false });
dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), override: false });

function generateShareablePassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*';
  const bytes = crypto.randomBytes(18);
  let out = '';
  for (let i = 0; i < 18; i++) {
    out += chars[bytes[i]! % chars.length];
  }
  return out;
}

function addDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * 86400000);
}

function toRange(adIso: string, startHr: number, endHr: number) {
  const [y, m, d] = adIso.split('-').map(Number);
  const start = new Date(nepalStartOfDayUtc({ year: y!, month: m!, day: d! }).getTime() + startHr * 3600000);
  const end = new Date(nepalStartOfDayUtc({ year: y!, month: m!, day: d! }).getTime() + endHr * 3600000);
  return `[${start.toISOString()},${end.toISOString()})`;
}

async function main() {
  const dbUrl = (process.env.SHOWCASE_MIGRATION_DATABASE_URL || process.env.MIGRATION_DATABASE_URL || '').trim();
  if (!dbUrl) throw new Error('SHOWCASE_MIGRATION_DATABASE_URL or MIGRATION_DATABASE_URL is required.');

  const isLocal = dbUrl.includes('localhost') || dbUrl.includes('127.0.0.1');
  const client = new Client({
    connectionString: dbUrl,
    ssl: !isLocal || dbUrl.includes('sslmode=require') ? { rejectUnauthorized: true } : undefined,
  });
  await client.connect();

  const IDS = {
    showcaseUser: '05000000-0000-4000-8000-000000000099',
    tenant: '15000000-0000-4000-8000-000000000001',
    brMain: '25000000-0000-4000-8000-000000000001',
    fyActive: '35000000-0000-4000-8000-000000000001',
    hallMain: '45000000-0000-4000-8000-000000000001',
    hallMini: '45000000-0000-4000-8000-000000000002',
    hallGarden: '45000000-0000-4000-8000-000000000003',
    cust1: '55000000-0000-4000-8000-000000000011',
    cust2: '55000000-0000-4000-8000-000000000012',
    cust3: '55000000-0000-4000-8000-000000000013',
    cust4: '55000000-0000-4000-8000-000000000014',
    cust5: '55000000-0000-4000-8000-000000000015',
  };

  const today = new Date();
  const bsToday = adToBs(today);
  const fyStartYear = bsToday.month >= 4 ? bsToday.year : bsToday.year - 1;
  const fyCode = `${fyStartYear}/${String((fyStartYear + 1) % 100).padStart(2, '0')}`;
  const fy = getFiscalYearBounds(fyCode);

  const dStr = (offsetDays: number) => {
    const dt = addDays(today, offsetDays);
    const ad = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kathmandu',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(dt);
    return {
      ad,
      bs: formatBsIso(adToBs(ad)),
    };
  };

  const dToday = dStr(0);
  const dMinus14 = dStr(-14);
  const dMinus7 = dStr(-7);
  const dPlus3 = dStr(3);
  const dPlus7 = dStr(7);
  const dPlus14 = dStr(14);
  const dPlus24 = dStr(24);
  const dPlus35 = dStr(35);

  const showcasePassword = generateShareablePassword();
  const pwHash = await hash(showcasePassword, {
    memoryCost: 19456,
    timeCost: 2,
    outputLen: 32,
    parallelism: 1,
  });

  const IMG = (file: string) => `/demo-venues/everest-banquets/${file}`;
  const everestConfig = websiteConfigSchema.parse({
    brandName: 'Everest Banquets',
    tagline: 'Timeless Nepali hospitality for weddings, receptions, and landmark gatherings.',
    isDemoShowcase: true,
    demoNotice:
      'Demonstration showcase venue — fictional business records and illustrative pricing powered by DX Ledger.',
    theme: {
      ivory: '#F8F5EF',
      forest: '#1D3029',
      gold: '#AA8B55',
      charcoal: '#292724',
      sand: '#E9DFD0',
    },
    hero: {
      eyebrow: 'Kathmandu Valley · Client Showcase Venue',
      headline: 'Where Nepali hospitality meets quiet grandeur',
      subheadline:
        'Three thoughtfully composed banquet spaces designed for weddings, receptions, family ceremonies, and executive gatherings.',
      imageUrl: IMG('hero-ballroom.jpg'),
      imageAlt: 'Everest Banquets grand ballroom prepared for an evening reception',
      primaryCtaLabel: 'Explore Our Venue',
      secondaryCtaLabel: 'Check Availability',
    },
    intro: {
      eyebrow: 'The Venue',
      title: 'Spaces shaped around warmth, ceremony, and unhurried celebration',
      body: 'From the first site visit to the final toast, Everest Banquets coordinates hall layouts, seasonal menus, floral staging, and service staff seamlessly through DX Ledger.',
      imageUrl: IMG('hall-annapurna.jpg'),
      imageAlt: 'Evening ambiance inside Mini Hall at Everest Banquets',
    },
    about: {
      title: 'Designed for calm, seamless hosting',
      lead: 'Everest Banquets is a fictional showcase venue demonstrating DX Ledger’s integrated hospitality website and management platform.',
      story:
        'Our approach brings together architectural calm, generous dining service, and disciplined event planning with dedicated setup and cleanup windows and clear written quotations.',
      philosophyTitle: 'Hospitality Philosophy',
      philosophyBody:
        'Thoughtful events feel effortless because the preparation behind them is structured. We pair warm Nepali dining traditions with transparent per-plate pricing and reliable backup power.',
      approachPoints: [
        { title: 'Private Consultations', description: 'Review hall configurations, lighting options, and preferred dates before placing a hold.' },
        { title: 'Transparent Estimates', description: 'Explore indicative per-plate packages and add-ons online with clear tax disclosure.' },
        { title: 'Dedicated Setup Buffers', description: 'Every reservation preserves dedicated setup and cleanup windows.' },
        { title: 'In-House Culinary Care', description: 'Balanced vegetarian, non-vegetarian, and regional Nepali courses prepared fresh.' },
      ],
      imageUrl: IMG('hall-annapurna.jpg'),
      imageAlt: 'Warm evening chandeliers and arched windows at Everest Banquets',
    },
    celebrations: [
      { title: 'Weddings', description: 'Traditional mandap staging and full-day ceremonial flexibility.', imageUrl: IMG('hero-ballroom.jpg') },
      { title: 'Receptions', description: 'Candlelit grand ballroom seating with warm acoustics.', imageUrl: IMG('hall-sagarmatha.jpg') },
      { title: 'Engagements & Bratabandha', description: 'Intimate halls for blessings and close-knit family luncheons.', imageUrl: IMG('hall-annapurna.jpg') },
      { title: 'Garden Celebrations', description: 'Open-air twilight gatherings for seasonal outdoor events.' },
      { title: 'Corporate Galas', description: 'Executive conferences and formal award dinners with reliable AV.' },
    ],
    contact: {
      phone: '+977-01-4000000',
      whatsapp: '9779800000000',
      email: 'events@everestbanquets.demo',
      address: 'Tinkune, Kathmandu, Nepal (Showcase Address)',
      openingHours: 'Sunday – Saturday, 09:00 – 20:00 NPT',
      mapEmbedUrl: null,
      instagramUrl: '',
      facebookUrl: '',
    },
    inquirySettings: {
      maxAvailabilityDaysAhead: 365,
      estimateVatRateBps: 1300,
      showEstimatedVat: true,
      taxDisclosureNote:
        'Indicative prices shown exclude 13% VAT unless noted otherwise. Official quotations are prepared by the venue team after confirming date and menu.',
    },
    legal: {
      privacyTitle: 'Privacy Policy (Showcase Venue)',
      privacyBody:
        'Information submitted via the Everest Banquets showcase website is stored strictly inside this isolated demonstration workspace and is never shared with third parties.',
      termsTitle: 'Terms & Conditions (Showcase Venue)',
      termsBody:
        'Availability checks, cost estimates, and inquiries on this showcase site are non-binding demonstrations only and do not create reservations or valid tax invoices.',
    },
    seo: {
      title: 'Everest Banquets — Showcase Venue | DX Ledger',
      description:
        'Interactive demonstration venue website integrated with DX Ledger by DX Creative Studio.',
      ogImageUrl: IMG('hero-ballroom.jpg'),
    },
  });

  try {
    await client.query('BEGIN');

    // 1. Restricted Showcase User (NEVER platform admin)
    await client.query(
      `INSERT INTO users (id, email, full_name, password_hash, is_platform_admin, is_showcase_user, mfa_required, is_active)
       VALUES ($1, 'preview@dxcreativestudio.com', 'Client Preview', $2, FALSE, TRUE, FALSE, TRUE)
       ON CONFLICT (email) DO UPDATE
       SET password_hash = EXCLUDED.password_hash,
           is_platform_admin = FALSE,
           is_showcase_user = TRUE,
           mfa_required = FALSE,
           is_active = TRUE,
           updated_at = now()`,
      [IDS.showcaseUser, pwHash],
    );

    const resolvedUserRes = await client.query<{ id: string }>(
      `SELECT id FROM users WHERE email = 'preview@dxcreativestudio.com' LIMIT 1`,
    );
    const showcaseUserId = resolvedUserRes.rows[0]!.id;

    // 2. Isolated Showcase Tenant (DEMO compliance mode strictly)
    await client.query(
      `INSERT INTO tenants (
         id, slug, legal_name, display_name, pan_number, vat_registered,
         address, phone, email, website, number_format, compliance_mode,
         regulatory_state, business_category, subscription_plan, billing_arrangement,
         status, is_showcase_tenant
       ) VALUES (
         $1, 'everest-banquets', 'Everest Banquets & Hospitality Pvt. Ltd.', 'Everest Banquets',
         '609845123', TRUE, 'Tinkune, Kathmandu, Nepal', '01-4000000',
         'events@everestbanquets.demo', 'dx-ledger.vercel.app/v/everest-banquets',
         'SOUTH_ASIA', 'DEMO', 'DOCUMENT_PREP', 'BANQUET_HOSPITALITY',
         'VENUE_PRO', 'SUBSCRIPTION', 'ACTIVE', TRUE
       )
       ON CONFLICT (id) DO UPDATE SET is_showcase_tenant = TRUE, compliance_mode = 'DEMO', regulatory_state = 'DOCUMENT_PREP'`,
      [IDS.tenant],
    );

    await client.query("SELECT set_config('app.is_platform_admin', 'true', true)");
    await client.query("SELECT set_config('app.current_tenant_id', '', true)");

    // 3. Branch & Modules
    await client.query(
      `INSERT INTO tenant_branches (id, tenant_id, code, name, address, phone, is_default)
       VALUES ($1, $2, 'TKN', 'Kathmandu Main Branch', 'Tinkune, Kathmandu', '01-4000000', TRUE)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.brMain, IDS.tenant],
    );

    await client.query(
      `INSERT INTO tenant_modules (tenant_id, module_key, is_enabled, enabled_at)
       VALUES
         ($1, 'core_billing', TRUE, now()),
         ($1, 'venue_banquet', TRUE, now()),
         ($1, 'public_venue_site', TRUE, now())
       ON CONFLICT (tenant_id, module_key) DO UPDATE SET is_enabled = TRUE`,
      [IDS.tenant],
    );

    await client.query(
      `INSERT INTO tenant_memberships (tenant_id, user_id, branch_id, role, is_active)
       VALUES ($1, $2, $3, 'MANAGER', TRUE)
       ON CONFLICT (tenant_id, user_id) DO UPDATE SET role = 'MANAGER', is_active = TRUE`,
      [IDS.tenant, showcaseUserId, IDS.brMain],
    );

    // 4. Scope strictly to Everest Banquets showcase tenant
    await client.query("SELECT set_config('app.is_platform_admin', 'false', true)");
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [IDS.tenant]);

    await client.query(
      `INSERT INTO fiscal_years (id, tenant_id, code, bs_start_date, bs_end_date, ad_start_at, ad_end_at, is_active, is_closed)
       VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, FALSE)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.fyActive, IDS.tenant, fy.code, fy.bsStartDate, fy.bsEndDate, fy.adStartAt, fy.adEndAt],
    );

    await client.query(
      `INSERT INTO document_sequences (tenant_id, fiscal_year_id, series_code, prefix, next_number, padding)
       VALUES ($1, $2, 'DEMO', $3, 10, 6)
       ON CONFLICT (tenant_id, fiscal_year_id, series_code) DO NOTHING`,
      [IDS.tenant, IDS.fyActive, `DEMO-${fy.code}-`],
    );

    await client.query(
      `INSERT INTO tax_rates (tenant_id, code, name, rate_bps, effective_from)
       SELECT $1::uuid, 'VAT_13', 'Standard VAT (13%)', 1300, '2020-07-16'
       WHERE NOT EXISTS (SELECT 1 FROM tax_rates WHERE tenant_id = $1::uuid AND code = 'VAT_13')`,
      [IDS.tenant],
    );
    await client.query(
      `INSERT INTO tax_rates (tenant_id, code, name, rate_bps, effective_from)
       SELECT $1::uuid, 'EXEMPT', 'VAT Exempt', 0, '2020-07-16'
       WHERE NOT EXISTS (SELECT 1 FROM tax_rates WHERE tenant_id = $1::uuid AND code = 'EXEMPT')`,
      [IDS.tenant],
    );

    const expCats = [
      ['FOOD', 'Food Supplies'],
      ['DECORATION', 'Decoration'],
      ['SOUND_LIGHTING', 'Sound & Lighting'],
      ['UTILITIES', 'Utilities'],
      ['SALARIES', 'Salaries'],
      ['MARKETING', 'Marketing'],
      ['RENT', 'Rent'],
      ['OFFICE', 'Office Expenses'],
    ] as const;
    for (const [code, name] of expCats) {
      await client.query(
        `INSERT INTO expense_categories (tenant_id, code, name)
         VALUES ($1, $2, $3) ON CONFLICT (tenant_id, code) DO NOTHING`,
        [IDS.tenant, code, name],
      );
    }

    // 5. Customers & Vendors
    await client.query(
      `INSERT INTO customers (id, tenant_id, code, name, customer_type, pan_vat_number, phone, email, address)
       VALUES
         ($1, $6, 'C-001', 'Anisha & Suman Shrestha', 'INDIVIDUAL', NULL, '9841001122', 'anisha.demo@example.com', 'Baneshwor, Kathmandu'),
         ($2, $6, 'C-002', 'Prakash & Rojina Gurung', 'INDIVIDUAL', NULL, '9851002233', 'prakash.demo@example.com', 'Sanepa, Lalitpur'),
         ($3, $6, 'C-003', 'Nabil Corporate Events', 'BUSINESS', '301245678', '01-4220000', 'events@nabilcorp.example', 'Durbar Marg, Kathmandu'),
         ($4, $6, 'C-004', 'Bikram Thapa', 'INDIVIDUAL', NULL, '9801003344', 'bikram.demo@example.com', 'Koteshwor, Kathmandu'),
         ($5, $6, 'C-005', 'Srijana Adhikari', 'INDIVIDUAL', NULL, '9849004455', 'srijana.demo@example.com', 'Bhaktapur')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.cust1, IDS.cust2, IDS.cust3, IDS.cust4, IDS.cust5, IDS.tenant],
    );

    await client.query(
      `INSERT INTO vendors (id, tenant_id, code, name, contact_person, phone, address, pan_vat_number, payment_terms_days)
       VALUES
         ('d5000000-0000-4000-8000-000000000001', $1, 'V-001', 'Kalimati Fresh Mart', 'Hari Prasad', '01-4281122', 'Kalimati, Kathmandu', '301112233', 15),
         ('d5000000-0000-4000-8000-000000000002', $1, 'V-002', 'Bloom Nepal Decor', 'Rina Shrestha', '9841556677', 'Kupandole, Lalitpur', '302223344', 30),
         ('d5000000-0000-4000-8000-000000000003', $1, 'V-003', 'Patan Sound & Lights', 'Binod Shakya', '9851334455', 'Lagankhel, Lalitpur', '303334455', 15)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.tenant],
    );

    // 6. Catalogue & Add-ons
    const catalog = [
      ['c5000000-0000-4000-8000-000000000001', 'BNQ-SLV', 'Silver Banquet Package', 'Packages', 'PACKAGE', 'Plates', 100000, 58000, 'TAXABLE_13', 'Hall with silver dinner buffet setup', false],
      ['c5000000-0000-4000-8000-000000000002', 'BNQ-GLD', 'Gold Wedding Package', 'Packages', 'PACKAGE', 'Plates', 140000, 79000, 'TAXABLE_13', 'Royal wedding buffet with live chaat counter', false],
      ['c5000000-0000-4000-8000-000000000003', 'DEC-STG', 'Stage Decoration', 'Decoration', 'ADDON', 'Unit', 3000000, 1400000, 'TAXABLE_13', 'Custom floral backdrop and warm uplighting', true],
      ['c5000000-0000-4000-8000-000000000004', 'SVC-DJ', 'DJ & Sound System', 'Services', 'ADDON', 'Unit', 1500000, 750000, 'TAXABLE_13', 'Full venue audio, mic, and DJ coordination', true],
      ['c5000000-0000-4000-8000-000000000005', 'ADD-PHO', 'Photography & Drone', 'Media', 'ADDON', 'Unit', 4500000, 2600000, 'TAXABLE_13', 'Event photo and highlight film coverage', true],
      ['c5000000-0000-4000-8000-000000000006', 'ADD-GEN', 'Generator Backup', 'Utilities', 'ADDON', 'Hours', 350000, 180000, 'TAXABLE_13', 'Diesel backup power per hour', true],
    ] as const;

    for (const [id, sku, name, cat, type, unit, sell, cost, tax, desc, isAddon] of catalog) {
      await client.query(
        `INSERT INTO catalog_items (
           id, tenant_id, sku, name, category, item_type, unit,
           selling_price_paisa, purchase_cost_paisa, tax_class, description,
           is_venue_addon, is_public_addon, pricing_method, public_description
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12,'FIXED',$11)
         ON CONFLICT (id) DO NOTHING`,
        [id, IDS.tenant, sku, name, cat, type, unit, sell, cost, tax, desc, isAddon],
      );
    }

    // 7. Halls (Main Hall 600, Mini Hall 200, Garden Lawn 400) & Shifts
    const halls = [
      {
        id: IDS.hallMain,
        code: 'HAL-MAIN',
        name: 'Main Hall',
        slug: 'main-hall',
        desc: 'Flagship pillar-free chandelier ballroom for grand weddings and receptions.',
        min: 200,
        max: 600,
        seat: 600,
        flt: 750,
        rent: 15000000,
        plate: 140000,
        photo: IMG('hall-sagarmatha.jpg'),
        summary: 'Our flagship pillar-free ballroom accommodating up to 600 seated guests.',
        highlights: ['Pillar-free layout', 'Bridal & family suite', 'Acoustic paneling', 'Backup generator'],
      },
      {
        id: IDS.hallMini,
        code: 'HAL-MINI',
        name: 'Mini Hall',
        slug: 'mini-hall',
        desc: 'Intimate climate-controlled hall ideal for engagements, Bratabandha, and conferences.',
        min: 60,
        max: 200,
        seat: 200,
        flt: 280,
        rent: 7500000,
        plate: 100000,
        photo: IMG('hall-annapurna.jpg'),
        summary: 'Warmly lit hall ideal for engagements, family ceremonies, and executive meetings.',
        highlights: ['Natural dusk light', 'Central AC', 'Pre-function foyer', 'AV projector'],
      },
      {
        id: IDS.hallGarden,
        code: 'HAL-GARDEN',
        name: 'Garden Lawn',
        slug: 'garden-lawn',
        desc: 'Open-air landscaped lawn designed for twilight weddings and outdoor receptions.',
        min: 120,
        max: 400,
        seat: 320,
        flt: 400,
        rent: 11000000,
        plate: 140000,
        photo: IMG('hero-ballroom.jpg'),
        summary: 'Landscaped open-air lawn suited for twilight receptions and seasonal celebrations.',
        highlights: ['Canopy string lights', 'Mandap pavilion', 'Covered dining wing', 'Valet drop-off'],
      },
    ];

    for (const h of halls) {
      await client.query(
        `INSERT INTO venue_halls (
           id, tenant_id, branch_id, code, name, description,
           min_capacity, max_capacity, seating_capacity, floating_capacity, parking_capacity,
           base_rent_paisa, default_per_plate_paisa, ac_charge_paisa, generator_charge_paisa,
           setup_buffer_minutes, cleanup_buffer_minutes, parking_info, facilities,
           is_public, public_slug, public_summary, public_highlights, photo_urls, show_base_rent_public
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,80,$11,$12,1500000,1000000,
           60,60,'On-site parking for 80 cars','["Central AC","Backup Generator","Bridal Room","Stage Setup"]'::jsonb,
           TRUE,$13,$14,$15::jsonb,$16::jsonb,FALSE
         ) ON CONFLICT (id) DO NOTHING`,
        [
          h.id, IDS.tenant, IDS.brMain, h.code, h.name, h.desc,
          h.min, h.max, h.seat, h.flt, h.rent, h.plate,
          h.slug, h.summary, JSON.stringify(h.highlights), JSON.stringify([h.photo]),
        ],
      );
    }

    const shifts = [
      ['MORNING', 'Morning Shift', '06:00', '11:30', 1],
      ['DAY', 'Day Shift', '11:30', '16:30', 2],
      ['EVENING', 'Evening Shift', '16:30', '22:30', 3],
      ['FULL_DAY', 'Full Day', '06:00', '22:30', 4],
    ] as const;
    for (const [code, label, st, en, sort] of shifts) {
      await client.query(
        `INSERT INTO venue_shift_configs (tenant_id, branch_id, code, label, start_time, end_time, spans_next_day, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,FALSE,$7) ON CONFLICT (tenant_id, branch_id, code) DO NOTHING`,
        [IDS.tenant, IDS.brMain, code, label, st, en, sort],
      );
    }

    // 8. Menu Items & Versioned Packages (Silver 1,000, Gold 1,400, Platinum 1,900)
    const menus = [
      ['a5000000-0000-4000-8000-000000000001', 'Fresh Mint Lemonade', 'WELCOME_DRINK', true, 4500],
      ['a5000000-0000-4000-8000-000000000002', 'Paneer Tikka Skewers', 'VEG_STARTER', true, 13000],
      ['a5000000-0000-4000-8000-000000000003', 'Chicken Sekuwa', 'NON_VEG_STARTER', false, 17000],
      ['a5000000-0000-4000-8000-000000000004', 'Dal Makhani & Shahi Paneer', 'MAIN_COURSE', true, 21000],
      ['a5000000-0000-4000-8000-000000000005', 'Classic Nepali Mutton Curry', 'MAIN_COURSE', false, 30000],
      ['a5000000-0000-4000-8000-000000000006', 'Jeera Pulao & Butter Naan', 'RICE_BREAD', true, 9000],
      ['a5000000-0000-4000-8000-000000000007', 'Hot Gulab Jamun & Kheer', 'DESSERT', true, 7000],
      ['a5000000-0000-4000-8000-000000000008', 'Live Chaat Counter', 'LIVE_COUNTER', true, 11000],
    ] as const;
    for (const [id, name, cat, veg, cost] of menus) {
      await client.query(
        `INSERT INTO venue_menu_items (id, tenant_id, name, category, is_veg, estimated_cost_paisa)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
        [id, IDS.tenant, name, cat, veg, cost],
      );
    }

    const pkgs = [
      ['b5000000-0000-4000-8000-000000000001', 'PKG-SLV', 'SILVER', 'Silver Package', 100000, 150, 1, 'Welcome drink, 2 starters, classic mains, rice, bread & dessert'],
      ['b5000000-0000-4000-8000-000000000002', 'PKG-GLD', 'GOLD', 'Gold Package', 140000, 200, 2, 'Welcome drinks, 4 starters, mutton & paneer mains, live chaat, desserts'],
      ['b5000000-0000-4000-8000-000000000003', 'PKG-PLT', 'PLATINUM', 'Platinum Package', 190000, 250, 3, 'Live counters, premium starters, mocktail bar & stage styling included'],
    ] as const;
    for (const [id, code, tier, name, price, minG, sort, desc] of pkgs) {
      await client.query(
        `INSERT INTO venue_packages (id, tenant_id, code, tier, name, description, current_version_no, is_public, public_sort_order, public_conditions)
         VALUES ($1,$2,$3,$4,$5,$6,1,TRUE,$7,'Minimum guest guarantee applies. Menu substitutions available upon consultation.')
         ON CONFLICT (id) DO NOTHING`,
        [id, IDS.tenant, code, tier, name, desc, sort],
      );
      await client.query(
        `INSERT INTO venue_package_versions (
           tenant_id, package_id, version_no, per_plate_price_paisa, min_guests,
           included_menu_item_ids, included_menu_snapshot, included_services, effective_from, created_by
         ) VALUES (
           $1,$2,1,$3,$4,
           '["a5000000-0000-4000-8000-000000000001","a5000000-0000-4000-8000-000000000002","a5000000-0000-4000-8000-000000000003","a5000000-0000-4000-8000-000000000004","a5000000-0000-4000-8000-000000000006","a5000000-0000-4000-8000-000000000007"]'::jsonb,
           '[{"name":"Fresh Mint Lemonade","category":"WELCOME_DRINK","isVeg":true},{"name":"Paneer Tikka Skewers","category":"VEG_STARTER","isVeg":true},{"name":"Chicken Sekuwa","category":"NON_VEG_STARTER","isVeg":false},{"name":"Dal Makhani & Shahi Paneer","category":"MAIN_COURSE","isVeg":true},{"name":"Jeera Pulao & Butter Naan","category":"RICE_BREAD","isVeg":true},{"name":"Hot Gulab Jamun & Kheer","category":"DESSERT","isVeg":true}]'::jsonb,
           '["Hall Setup","Table Linens","Service Staff","Backup Lighting"]'::jsonb,
           $5,$6
         ) ON CONFLICT (tenant_id, package_id, version_no) DO NOTHING`,
        [IDS.tenant, id, price, minG, fy.bsStartDate, showcaseUserId],
      );
    }

    // 9. Active Current & Future Bookings (Wedding, Reception, Corporate, Hold, Completed)
    const bookings = [
      { id: '65000000-0000-4000-8000-000000000011', hall: IDS.hallMain, code: 'BK-SC-001', cust: IDS.cust5, title: 'Adhikari Anniversary Gala', type: 'ANNIVERSARY', d: dMinus14, shift: 'EVENING', hr: [17, 22], bhr: [16, 23], status: 'COMPLETED', guests: 260, est: 41132000 },
      { id: '65000000-0000-4000-8000-000000000012', hall: IDS.hallMini, code: 'BK-SC-002', cust: IDS.cust3, title: 'Nabil Executive Summit', type: 'CORPORATE', d: dToday, shift: 'DAY', hr: [9, 16], bhr: [8, 17], status: 'CONFIRMED', guests: 150, est: 23730000 },
      { id: '65000000-0000-4000-8000-000000000013', hall: IDS.hallMain, code: 'BK-SC-003', cust: IDS.cust1, title: 'Anisha & Suman Wedding Reception', type: 'RECEPTION', d: dToday, shift: 'EVENING', hr: [17, 22], bhr: [16, 23], status: 'CONFIRMED', guests: 400, est: 66670000 },
      { id: '65000000-0000-4000-8000-000000000014', hall: IDS.hallMain, code: 'BK-SC-004', cust: IDS.cust2, title: 'Prakash & Rojina Wedding', type: 'WEDDING', d: dPlus7, shift: 'FULL_DAY', hr: [7, 22], bhr: [6, 23], status: 'CONFIRMED', guests: 520, est: 82264000 },
      { id: '65000000-0000-4000-8000-000000000015', hall: IDS.hallGarden, code: 'BK-SC-005', cust: IDS.cust4, title: 'Thapa Family Engagement', type: 'ENGAGEMENT', d: dPlus14, shift: 'EVENING', hr: [16, 22], bhr: [15, 23], status: 'TENTATIVE_HOLD', guests: 200, est: 31640000 },
    ];

    for (const b of bookings) {
      await client.query(
        `INSERT INTO venue_reservations (
           id, tenant_id, branch_id, hall_id, booking_code, customer_id, event_title, event_type,
           event_date_bs, event_date_ad, shift_type, event_range, blocked_range, status,
           hold_expires_at, estimated_guests, guaranteed_guests, buffer_guests, estimated_total_paisa,
           assigned_manager_id, created_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::tstzrange,$13::tstzrange,$14,$15,$16,$16,20,$17,$18,$18)
         ON CONFLICT (id) DO NOTHING`,
        [
          b.id, IDS.tenant, IDS.brMain, b.hall, b.code, b.cust, b.title, b.type,
          b.d.bs, b.d.ad, b.shift, toRange(b.d.ad, b.hr[0]!, b.hr[1]!), toRange(b.d.ad, b.bhr[0]!, b.bhr[1]!),
          b.status, b.status === 'TENTATIVE_HOLD' ? addDays(today, 4).toISOString() : null,
          b.guests, b.est, showcaseUserId,
        ],
      );
      await client.query(
        `INSERT INTO venue_hall_allocations (tenant_id, reservation_id, hall_id, event_range, blocked_range, is_active)
         VALUES ($1,$2,$3,$4::tstzrange,$5::tstzrange,$6)
         ON CONFLICT (tenant_id, reservation_id, hall_id) DO NOTHING`,
        [
          IDS.tenant, b.id, b.hall,
          toRange(b.d.ad, b.hr[0]!, b.hr[1]!),
          toRange(b.d.ad, b.bhr[0]!, b.bhr[1]!),
          b.status === 'CONFIRMED' || b.status === 'TENTATIVE_HOLD',
        ],
      );
    }

    // 10. CRM Inquiries
    await client.query(
      `INSERT INTO venue_inquiries (
         id, tenant_id, branch_id, interested_hall_id, contact_name, phone, email,
         event_type, stage, source, preferred_date_bs, preferred_date_ad, preferred_shift,
         estimated_guests, estimated_value_paisa, assigned_to, notes
       ) VALUES
         ('85000000-0000-4000-8000-000000000001', $1, $2, $3, 'Kabita & Niraj Joshi', '9841778899', 'kabita.demo@example.com', 'WEDDING', 'SITE_VISIT', 'WEBSITE', $6, $7, 'FULL_DAY', 450, 71190000, $5, 'Requested Gold menu walkthrough.'),
         ('85000000-0000-4000-8000-000000000002', $1, $2, $4, 'Apex Tech Nepal', '9851224466', 'events@apextech.example', 'CORPORATE', 'QUOTATION', 'REFERRAL', $8, $9, 'DAY', 180, 22600000, $5, 'Annual product summit inquiry.'),
         ('85000000-0000-4000-8000-000000000003', $1, $2, $3, 'Manisha Bhattarai', '9808334455', 'manisha.demo@example.com', 'RECEPTION', 'INQUIRY', 'WHATSAPP', $10, $11, 'EVENING', 320, 48000000, $5, 'Prefers Garden Lawn twilight lighting.')
       ON CONFLICT (id) DO NOTHING`,
      [
        IDS.tenant, IDS.brMain, IDS.hallMain, IDS.hallMini, showcaseUserId,
        dPlus24.bs, dPlus24.ad, dPlus3.bs, dPlus3.ad, dPlus35.bs, dPlus35.ad,
      ],
    );

    // 11. Sample DEMO Invoices, Payments, Advances & Refundable Security Deposits
    const invoices = [
      { id: '75000000-0000-4000-8000-000000000011', cust: IDS.cust1, custName: 'Anisha & Suman Shrestha', res: '65000000-0000-4000-8000-000000000013', seq: 1, d: dToday, due: dPlus14.ad, sub: 59000000n, disc: 0n, tax: 59000000n, vat: 7670000n, grand: 66670000n },
      { id: '75000000-0000-4000-8000-000000000012', cust: IDS.cust3, custName: 'Nabil Corporate Events', res: '65000000-0000-4000-8000-000000000012', seq: 2, d: dMinus7, due: dPlus7.ad, sub: 21000000n, disc: 0n, tax: 21000000n, vat: 2730000n, grand: 23730000n },
      { id: '75000000-0000-4000-8000-000000000013', cust: IDS.cust5, custName: 'Srijana Adhikari', res: '65000000-0000-4000-8000-000000000011', seq: 3, d: dMinus14, due: dToday.ad, sub: 36400000n, disc: 0n, tax: 36400000n, vat: 4732000n, grand: 41132000n },
    ];
    for (const inv of invoices) {
      const num = `DEMO-${fy.code}-${String(inv.seq).padStart(6, '0')}`;
      const isInv1 = inv.id === '75000000-0000-4000-8000-000000000011';
      await client.query(
        `INSERT INTO invoices (
           id, tenant_id, branch_id, fiscal_year_id, customer_id, status, compliance_mode, invoice_type, tax_point_mode,
           series_code, sequence_number, invoice_number, invoice_date_bs, invoice_date_ad, due_date_ad,
           payment_terms, reservation_id, subtotal_paisa, discount_paisa, taxable_paisa, exempt_paisa, vat_paisa,
           grand_total_paisa, amount_in_words, buyer_snapshot, seller_snapshot, issued_at, issued_by, created_by
         ) VALUES (
           $1,$2,$3,$4,$5,$22,'DEMO','TAX_INVOICE','FULL_AT_INVOICE',
           'DEMO',$6,$7,$8,$9,$10,'Due within 15 days',$11,$12,$13,$14,0,$15,$16,$17,$18::jsonb,$19::jsonb,$20,$21,$21
         ) ON CONFLICT (id) DO NOTHING`,
        [
          inv.id, IDS.tenant, IDS.brMain, IDS.fyActive, inv.cust,
          inv.seq, num, inv.d.bs, inv.d.ad, inv.due, inv.res,
          inv.sub.toString(), inv.disc.toString(), inv.tax.toString(), inv.vat.toString(), inv.grand.toString(),
          paisaToNepaliWords(inv.grand),
          JSON.stringify({ name: inv.custName }),
          JSON.stringify({ name: 'Everest Banquets & Hospitality Pvt. Ltd.', pan: '609845123' }),
          `${inv.d.ad}T08:00:00Z`, showcaseUserId, isInv1 ? 'DRAFT' : 'ISSUED',
        ],
      );
    }

    const inv1ItemCheck = await client.query(
      `SELECT 1 FROM invoice_items WHERE invoice_id = '75000000-0000-4000-8000-000000000011' LIMIT 1`,
    );
    if (inv1ItemCheck.rowCount === 0) {
      await client.query(
        `INSERT INTO invoice_items (
           tenant_id, invoice_id, catalog_item_id, sort_order, title, description, unit,
           quantity_milli, rate_paisa, line_discount_type, line_discount_value, line_discount_paisa,
           allocated_invoice_discount_paisa, tax_class, tax_rate_bps,
           line_subtotal_paisa, line_taxable_paisa, line_vat_paisa, line_total_paisa
         ) VALUES
           ($1, '75000000-0000-4000-8000-000000000011', 'c5000000-0000-4000-8000-000000000002', 1, 'Gold Wedding Package', '400 guests dining & ballroom setup', 'Plates', 400000, 140000, 'FIXED', 0, 0, 0, 'TAXABLE_13', 1300, 56000000, 56000000, 7280000, 63280000),
           ($1, '75000000-0000-4000-8000-000000000011', 'c5000000-0000-4000-8000-000000000003', 2, 'Stage Decoration', 'Floral backdrop and lighting', 'Unit', 1000, 3000000, 'FIXED', 0, 0, 0, 'TAXABLE_13', 1300, 3000000, 3000000, 390000, 3390000)`,
        [IDS.tenant],
      );
      await client.query(
        `UPDATE invoices SET status = 'ISSUED' WHERE id = '75000000-0000-4000-8000-000000000011' AND status = 'DRAFT'`,
      );
    }

    const payments = [
      { id: '95000000-0000-4000-8000-000000000011', cust: IDS.cust1, num: 'ADV-SC-001', type: 'CUSTOMER_ADVANCE', method: 'BANK_TRANSFER', amt: 15000000n, d: dMinus7, res: '65000000-0000-4000-8000-000000000013', inv: '75000000-0000-4000-8000-000000000011' },
      { id: '95000000-0000-4000-8000-000000000012', cust: IDS.cust3, num: 'RCT-SC-002', type: 'RECEIVABLE_PAYMENT', method: 'FONEPAY_QR', amt: 23730000n, d: dToday, res: '65000000-0000-4000-8000-000000000012', inv: '75000000-0000-4000-8000-000000000012' },
      { id: '95000000-0000-4000-8000-000000000013', cust: IDS.cust5, num: 'RCT-SC-003', type: 'RECEIVABLE_PAYMENT', method: 'BANK_TRANSFER', amt: 41132000n, d: dMinus14, res: '65000000-0000-4000-8000-000000000011', inv: '75000000-0000-4000-8000-000000000013' },
      { id: '95000000-0000-4000-8000-000000000014', cust: IDS.cust2, num: 'DEP-SC-004', type: 'SECURITY_DEPOSIT', method: 'ESEWA', amt: 5000000n, d: dMinus7, res: '65000000-0000-4000-8000-000000000014', inv: null },
    ];
    for (const p of payments) {
      await client.query(
        `INSERT INTO payments (
           id, tenant_id, branch_id, fiscal_year_id, customer_id, receipt_number, ledger_type, method,
           amount_paisa, payment_date_bs, payment_date_ad, reference_no, reservation_id, recorded_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$6,$12,$13)
         ON CONFLICT (id) DO NOTHING`,
        [p.id, IDS.tenant, IDS.brMain, IDS.fyActive, p.cust, p.num, p.type, p.method, p.amt.toString(), p.d.bs, p.d.ad, p.res, showcaseUserId],
      );
      if (p.inv) {
        await client.query(
          `INSERT INTO payment_allocations (id, tenant_id, payment_id, invoice_id, allocated_paisa, allocated_by)
           VALUES ($1,$2,$1,$3,$4,$5) ON CONFLICT (id) DO NOTHING`,
          [p.id, IDS.tenant, p.inv, p.amt.toString(), showcaseUserId],
        );
      }
    }

    // 12. Direct Event & Overhead Expenses (for Event Contribution Margin examples)
    const expenses = [
      ['e5000000-0000-4000-8000-000000000001', 'Kalimati Fresh Mart', '65000000-0000-4000-8000-000000000013', dToday, 'FOOD', true, 16500000n],
      ['e5000000-0000-4000-8000-000000000002', 'Bloom Nepal Decor', '65000000-0000-4000-8000-000000000013', dToday, 'DECORATION', true, 6400000n],
      ['e5000000-0000-4000-8000-000000000003', 'Patan Sound & Lights', '65000000-0000-4000-8000-000000000011', dMinus14, 'SOUND_LIGHTING', true, 3200000n],
      ['e5000000-0000-4000-8000-000000000004', 'Nepal Electricity Authority', null, dMinus7, 'UTILITIES', false, 4800000n],
    ] as const;
    for (const [id, vendor, resId, d, cat, direct, total] of expenses) {
      await client.query(
        `INSERT INTO expenses (
           id, tenant_id, branch_id, fiscal_year_id, vendor_name, reservation_id,
           expense_date_bs, expense_date_ad, cost_category, is_direct_event_cost,
           subtotal_paisa, vat_paisa, total_paisa, payment_method, recorded_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,0,$11,'BANK_TRANSFER',$12)
         ON CONFLICT (id) DO NOTHING`,
        [id, IDS.tenant, IDS.brMain, IDS.fyActive, vendor, resId, d.bs, d.ad, cat, direct, total.toString(), showcaseUserId],
      );
    }

    // 13. Published Public Venue Website (noindex=TRUE for showcase)
    await client.query(
      `INSERT INTO venue_websites (tenant_id, status, published_at, published_by, noindex, draft_config, published_config, updated_by)
       VALUES ($1, 'PUBLISHED', now(), $2, TRUE, $3::jsonb, $3::jsonb, $2)
       ON CONFLICT (tenant_id) DO UPDATE
       SET draft_config = EXCLUDED.draft_config,
           published_config = EXCLUDED.published_config,
           status = 'PUBLISHED',
           updated_at = now()`,
      [IDS.tenant, showcaseUserId, JSON.stringify(everestConfig)],
    );

    const gallery = [
      ['f6000000-0000-4000-8000-000000000001', 'WEDDINGS', 'Heritage Ballroom Wedding Setup', 'Carved timber beams, silk drapery, brass chandeliers, and marigold-jasmine florals.', 'Wedding stage at Everest Banquets', IMG('hero-ballroom.jpg'), 1],
      ['f6000000-0000-4000-8000-000000000002', 'RECEPTIONS', 'Main Hall Reception Tablescape', 'Pillar-free reception hall accommodating up to 600 seated guests.', 'Main Hall reception setup', IMG('hall-sagarmatha.jpg'), 2],
      ['f6000000-0000-4000-8000-000000000003', 'HALL_INTERIORS', 'Mini Hall Evening Gathering', 'Intimate climate-controlled hall for engagements and corporate summits.', 'Mini Hall interior view', IMG('hall-annapurna.jpg'), 3],
    ] as const;
    for (const [id, cat, title, cap, alt, url, sort] of gallery) {
      await client.query(
        `INSERT INTO venue_gallery_items (id, tenant_id, category, title, caption, alt_text, image_url, sort_order, is_published, is_featured, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,TRUE,TRUE,$9)
         ON CONFLICT (id) DO NOTHING`,
        [id, IDS.tenant, cat, title, cap, alt, url, sort, showcaseUserId],
      );
    }

    await client.query('COMMIT');

    const handoverFile = (process.env.HANDOVER_FILE || 'DX_LEDGER_PRIVATE_HANDOVER.local.txt').trim();
    const targetPath = path.resolve(process.cwd(), handoverFile);
    const block = [
      '============================================================',
      'DX LEDGER — SHAREABLE CLIENT SHOWCASE ACCOUNT (READ-ONLY)',
      '============================================================',
      'Workspace:   Everest Banquets (Isolated Fictional Showcase)',
      'Email:       preview@dxcreativestudio.com',
      'Role:        MANAGER (Restricted Showcase / Read-Only Server Guard)',
      `Password:    ${showcasePassword}`,
      'Login URL:   https://dx-ledger.vercel.app/login',
      'Public Site: https://dx-ledger.vercel.app/v/everest-banquets',
      '',
      'Security notes:',
      '- Rotate or disable this password anytime from /platform-admin -> Client Showcase.',
      '- Never reuse your Platform Administrator password for showcase sharing.',
      '- Delete this file after saving credentials in your password manager.',
      '',
    ].join('\n');
    fs.appendFileSync(targetPath, block, 'utf8');

    console.log('[showcase-seed] SUCCESS: Everest Banquets isolated showcase workspace & preview user ready.');
    console.log(`[showcase-seed] Credentials saved privately to ${handoverFile} (never printed to stdout).`);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('[showcase-seed] FAILED:', err instanceof Error ? err.message : err);
  process.exit(1);
});
