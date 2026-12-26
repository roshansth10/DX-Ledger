import path from 'node:path';
import dotenv from 'dotenv';
import { hash } from '@node-rs/argon2';
import { Client } from 'pg';
import { paisaToNepaliWords } from '../lib/amount-in-words';
import { bsToAd, formatAdIso, getFiscalYearBounds, nepalStartOfDayUtc } from '../lib/nepali-date';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

async function seed() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') {
    throw new Error('Demo seed scripts are disabled in production.');
  }
  const migrationUrl = process.env.MIGRATION_DATABASE_URL;
  const demoPassword = process.env.DEMO_SEED_PASSWORD;
  const adminPassword = process.env.PLATFORM_ADMIN_SEED_PASSWORD;

  if (!migrationUrl) throw new Error('MIGRATION_DATABASE_URL is not set.');
  if (!demoPassword || demoPassword.startsWith('CHANGE_ME')) {
    throw new Error('DEMO_SEED_PASSWORD must be configured in .env.local.');
  }
  if (!adminPassword || adminPassword.startsWith('CHANGE_ME')) {
    throw new Error('PLATFORM_ADMIN_SEED_PASSWORD must be configured in .env.local.');
  }

  const demoHash = await hash(demoPassword, {
    memoryCost: 19456,
    timeCost: 2,
    outputLen: 32,
    parallelism: 1,
  });
  const adminHash = await hash(adminPassword, {
    memoryCost: 19456,
    timeCost: 2,
    outputLen: 32,
    parallelism: 1,
  });

  const client = new Client({ connectionString: migrationUrl });
  await client.connect();

  try {
    await client.query('BEGIN');

    // Deterministic UUIDs make re-seeding completely idempotent
    const IDS = {
      platformAdmin: '00000000-0000-4000-8000-000000000001',
      ebOwner: '00000000-0000-4000-8000-000000000011',
      ebManager: '00000000-0000-4000-8000-000000000012',
      ebCashier: '00000000-0000-4000-8000-000000000013',
      ebKitchen: '00000000-0000-4000-8000-000000000014',
      haOwner: '00000000-0000-4000-8000-000000000021',

      everest: '10000000-0000-4000-8000-000000000001',
      himalaya: '10000000-0000-4000-8000-000000000002',

      ebBranchMain: '20000000-0000-4000-8000-000000000001',
      ebBranchJhamsikhel: '20000000-0000-4000-8000-000000000002',
      haBranchMain: '20000000-0000-4000-8000-000000000011',

      ebFy2082: '30000000-0000-4000-8000-000000000001',
      ebFy2083: '30000000-0000-4000-8000-000000000002',
      haFy2083: '30000000-0000-4000-8000-000000000011',

      hallSagarmatha: '40000000-0000-4000-8000-000000000001',
      hallAnnapurna: '40000000-0000-4000-8000-000000000002',
      hallMachhapuchhre: '40000000-0000-4000-8000-000000000003',
    };

    // 1. Users
    const usersData = [
      [IDS.platformAdmin, 'admin@dxcreativestudio.com', 'DX Platform Admin', adminHash, true],
      [IDS.ebOwner, 'owner@everestbanquets.demo', 'Deepak Shrestha', demoHash, false],
      [IDS.ebManager, 'manager@everestbanquets.demo', 'Sunita Maharjan', demoHash, false],
      [IDS.ebCashier, 'cashier@everestbanquets.demo', 'Ramesh Tamang', demoHash, false],
      [IDS.ebKitchen, 'kitchen@everestbanquets.demo', 'Chef Gopal Rai', demoHash, false],
      [IDS.haOwner, 'owner@himalayaadvisory.demo', 'Prativa Karki', demoHash, false],
    ] as const;

    for (const [id, email, name, pwHash, isAdmin] of usersData) {
      await client.query(
        `INSERT INTO users (id, email, full_name, password_hash, is_platform_admin, is_active)
         VALUES ($1, $2, $3, $4, $5, TRUE)
         ON CONFLICT (email) DO UPDATE SET full_name = EXCLUDED.full_name, password_hash = EXCLUDED.password_hash`,
        [id, email, name, pwHash, isAdmin],
      );
    }

    // 2. Tenants
    await client.query(
      `INSERT INTO tenants (id, slug, legal_name, display_name, pan_number, vat_registered, address, phone, email, website, number_format, compliance_mode, subscription_plan, status)
       VALUES
         ($1, 'everest-banquets', 'Everest Banquets & Hospitality Pvt. Ltd.', 'Everest Banquets', '609845123', TRUE, 'Tinkune, Kathmandu', '01-4112233', 'info@everestbanquets.demo', 'everestbanquets.demo', 'SOUTH_ASIA', 'DEMO', 'VENUE_PRO', 'ACTIVE'),
         ($2, 'himalaya-advisory', 'Himalaya Advisory Services Pvt. Ltd.', 'Himalaya Advisory Services', '605432198', TRUE, 'Pulchowk, Lalitpur', '01-5523344', 'hello@himalayaadvisory.demo', 'himalayaadvisory.demo', 'SOUTH_ASIA', 'DEMO', 'CORE_BILLING', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.everest, IDS.himalaya],
    );

    // 3. Branches (set platform admin RLS context for FORCE ROW LEVEL SECURITY tables)
    await client.query("SELECT set_config('app.is_platform_admin', 'true', true)");
    await client.query("SELECT set_config('app.current_tenant_id', '', true)");
    await client.query(
      `INSERT INTO tenant_branches (id, tenant_id, code, name, address, phone, is_default)
       VALUES
         ($1, $4, 'TKN', 'Tinkune Main Branch', 'Tinkune, Kathmandu', '01-4112233', TRUE),
         ($2, $4, 'JHM', 'Jhamsikhel Annex', 'Jhamsikhel, Lalitpur', '01-5541122', FALSE),
         ($3, $5, 'PLK', 'Pulchowk Office', 'Pulchowk, Lalitpur', '01-5523344', TRUE)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.ebBranchMain, IDS.ebBranchJhamsikhel, IDS.haBranchMain, IDS.everest, IDS.himalaya],
    );

    // 4. Modules
    await client.query(
      `INSERT INTO tenant_modules (tenant_id, module_key, is_enabled, enabled_at)
       VALUES
         ($1, 'core_billing', TRUE, now()),
         ($1, 'venue_banquet', TRUE, now()),
         ($1, 'public_venue_site', FALSE, NULL),
         ($2, 'core_billing', TRUE, now()),
         ($2, 'venue_banquet', FALSE, NULL),
         ($2, 'public_venue_site', FALSE, NULL)
       ON CONFLICT (tenant_id, module_key) DO UPDATE SET is_enabled = EXCLUDED.is_enabled`,
      [IDS.everest, IDS.himalaya],
    );

    // 5. Memberships (everest owner also owns himalaya to demonstrate live workspace switcher)
    await client.query(
      `INSERT INTO tenant_memberships (tenant_id, user_id, branch_id, role, is_active)
       VALUES
         ($1, $3, $7, 'OWNER', TRUE),
         ($1, $4, $7, 'MANAGER', TRUE),
         ($1, $5, $7, 'CASHIER', TRUE),
         ($1, $6, $7, 'KITCHEN_EVENT_STAFF', TRUE),
         ($2, $3, $8, 'OWNER', TRUE),
         ($2, $9, $8, 'OWNER', TRUE)
       ON CONFLICT (tenant_id, user_id) DO NOTHING`,
      [
        IDS.everest,
        IDS.himalaya,
        IDS.ebOwner,
        IDS.ebManager,
        IDS.ebCashier,
        IDS.ebKitchen,
        IDS.ebBranchMain,
        IDS.haBranchMain,
        IDS.haOwner,
      ],
    );

    // 6. Fiscal Years & Tax Rates (switch tenant RLS context per tenant)
    const fy82 = getFiscalYearBounds('2082/83');
    const fy83 = getFiscalYearBounds('2083/84');

    await client.query("SELECT set_config('app.is_platform_admin', 'false', true)");
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [IDS.everest]);
    await client.query(
      `INSERT INTO fiscal_years (id, tenant_id, code, bs_start_date, bs_end_date, ad_start_at, ad_end_at, is_active, is_closed)
       VALUES
         ($1, $3, $4, $5, $6, $7, $8, FALSE, TRUE),
         ($2, $3, $9, $10, $11, $12, $13, TRUE, FALSE)
       ON CONFLICT (id) DO NOTHING`,
      [
        IDS.ebFy2082,
        IDS.ebFy2083,
        IDS.everest,
        fy82.code,
        fy82.bsStartDate,
        fy82.bsEndDate,
        fy82.adStartAt,
        fy82.adEndAt,
        fy83.code,
        fy83.bsStartDate,
        fy83.bsEndDate,
        fy83.adStartAt,
        fy83.adEndAt,
      ],
    );

    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [IDS.himalaya]);
    await client.query(
      `INSERT INTO fiscal_years (id, tenant_id, code, bs_start_date, bs_end_date, ad_start_at, ad_end_at, is_active, is_closed)
       VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, FALSE)
       ON CONFLICT (id) DO NOTHING`,
      [
        IDS.haFy2083,
        IDS.himalaya,
        fy83.code,
        fy83.bsStartDate,
        fy83.bsEndDate,
        fy83.adStartAt,
        fy83.adEndAt,
      ],
    );

    for (const [tid, fyId] of [
      [IDS.everest, IDS.ebFy2083],
      [IDS.himalaya, IDS.haFy2083],
    ] as const) {
      await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [tid]);
      await client.query(
        `INSERT INTO document_sequences (tenant_id, fiscal_year_id, series_code, prefix, next_number, padding)
         VALUES ($1, $2, 'DEMO', 'DEMO-2083/84-', 10, 6)
         ON CONFLICT (tenant_id, fiscal_year_id, series_code) DO NOTHING`,
        [tid, fyId],
      );
      await client.query(
        `INSERT INTO tax_rates (tenant_id, code, name, rate_bps, effective_from)
         SELECT $1::uuid, 'VAT_13', 'Standard VAT (13%)', 1300, '2020-07-16'
         WHERE NOT EXISTS (SELECT 1 FROM tax_rates WHERE tenant_id = $1::uuid AND code = 'VAT_13')`,
        [tid],
      );
      await client.query(
        `INSERT INTO tax_rates (tenant_id, code, name, rate_bps, effective_from)
         SELECT $1::uuid, 'EXEMPT', 'VAT Exempt', 0, '2020-07-16'
         WHERE NOT EXISTS (SELECT 1 FROM tax_rates WHERE tenant_id = $1::uuid AND code = 'EXEMPT')`,
        [tid],
      );
    }

    // =========================================================================
    // 7. Everest Banquets Demo Records (scoped under tenant)
    // =========================================================================
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [IDS.everest]);
    const ebCust = {
      anisha: '50000000-0000-4000-8000-000000000001',
      prakash: '50000000-0000-4000-8000-000000000002',
      nabil: '50000000-0000-4000-8000-000000000003',
      bikram: '50000000-0000-4000-8000-000000000004',
      srijana: '50000000-0000-4000-8000-000000000005',
    };

    await client.query(
      `INSERT INTO customers (id, tenant_id, code, name, customer_type, pan_vat_number, phone, email, address)
       VALUES
         ($1, $6, 'C-001', 'Anisha & Suman Shrestha', 'INDIVIDUAL', NULL, '9841223344', 'anisha.suman@example.com', 'Baneshwor, Kathmandu'),
         ($2, $6, 'C-002', 'Prakash & Rojina Gurung', 'INDIVIDUAL', NULL, '9851098765', 'prakash.g@example.com', 'Sanepa, Lalitpur'),
         ($3, $6, 'C-003', 'Nabil Corporate Events', 'BUSINESS', '301245678', '01-4227181', 'events@nabilcorp.example', 'Durbar Marg, Kathmandu'),
         ($4, $6, 'C-004', 'Bikram Thapa', 'INDIVIDUAL', NULL, '9801122334', 'bikram.t@example.com', 'Koteshwor, Kathmandu'),
         ($5, $6, 'C-005', 'Srijana Adhikari', 'INDIVIDUAL', NULL, '9849556677', 'srijana.a@example.com', 'Bhaktapur')
       ON CONFLICT (id) DO NOTHING`,
      [ebCust.anisha, ebCust.prakash, ebCust.nabil, ebCust.bikram, ebCust.srijana, IDS.everest],
    );

    // Halls
    await client.query(
      `INSERT INTO venue_halls (id, tenant_id, branch_id, code, name, description, min_capacity, max_capacity, base_rent_paisa, default_per_plate_paisa, ac_charge_paisa, generator_charge_paisa, parking_info, facilities)
       VALUES
         ($1, $4, $5, 'HAL-SGB', 'Sagarmatha Grand Ballroom', 'Main pillar-less chandelier ballroom for grand weddings and receptions.', 250, 800, 15000000, 145000, 2500000, 1500000, 'Parking for 120 cars & 200 bikes', '["Central AC","Bridal Suite","Stage LED","Valet Parking","Backup Generator"]'::jsonb),
         ($2, $4, $5, 'HAL-ACH', 'Annapurna Crystal Hall', 'Modern mid-size hall ideal for corporate summits, engagements, and sangeet.', 100, 350, 8500000, 120000, 1500000, 1000000, 'Shared basement parking', '["Central AC","Projector & PA","Green Room","Backup Generator"]'::jsonb),
         ($3, $4, $6, 'HAL-MCT', 'Machhapuchhre Terrace', 'Open-air landscaped courtyard and glass pavilion at Jhamsikhel.', 80, 250, 9500000, 130000, 0, 1000000, 'Parking for 40 cars', '["Garden Lawn","Canopy Lighting","Live Counter Deck"]'::jsonb)
       ON CONFLICT (id) DO NOTHING`,
      [
        IDS.hallSagarmatha,
        IDS.hallAnnapurna,
        IDS.hallMachhapuchhre,
        IDS.everest,
        IDS.ebBranchMain,
        IDS.ebBranchJhamsikhel,
      ],
    );

    // Venue Reservations (today = 2026-12-26 / 2083-09-11 Poush)
    const mkRange = (adIso: string, startHr: number, endHr: number) => {
      const [y, m, d] = adIso.split('-').map(Number);
      const start = new Date(nepalStartOfDayUtc({ year: y!, month: m!, day: d! }).getTime() + startHr * 3600000);
      const end = new Date(nepalStartOfDayUtc({ year: y!, month: m!, day: d! }).getTime() + endHr * 3600000);
      return `[${start.toISOString()},${end.toISOString()})`;
    };

    const reservations = [
      {
        id: '60000000-0000-4000-8000-000000000001',
        hall: IDS.hallSagarmatha,
        branch: IDS.ebBranchMain,
        code: 'BK-2083-024',
        cust: ebCust.anisha,
        title: 'Anisha & Suman Wedding Reception',
        type: 'RECEPTION',
        bs: '2083-09-11',
        ad: '2026-12-26',
        shift: 'EVENING',
        range: mkRange('2026-12-26', 16, 23),
        status: 'CONFIRMED',
        guests: 400,
      },
      {
        id: '60000000-0000-4000-8000-000000000002',
        hall: IDS.hallAnnapurna,
        branch: IDS.ebBranchMain,
        code: 'BK-2083-025',
        cust: ebCust.nabil,
        title: 'Nabil Annual Leadership Conclave',
        type: 'CORPORATE',
        bs: '2083-09-11',
        ad: '2026-12-26',
        shift: 'DAY',
        range: mkRange('2026-12-26', 9, 16),
        status: 'CONFIRMED',
        guests: 180,
      },
      {
        id: '60000000-0000-4000-8000-000000000003',
        hall: IDS.hallSagarmatha,
        branch: IDS.ebBranchMain,
        code: 'BK-2083-026',
        cust: ebCust.prakash,
        title: 'Prakash & Rojina Wedding',
        type: 'WEDDING',
        bs: '2083-09-14',
        ad: '2026-12-29',
        shift: 'FULL_DAY',
        range: mkRange('2026-12-29', 7, 23),
        status: 'CONFIRMED',
        guests: 550,
      },
      {
        id: '60000000-0000-4000-8000-000000000004',
        hall: IDS.hallMachhapuchhre,
        branch: IDS.ebBranchJhamsikhel,
        code: 'BK-2083-027',
        cust: ebCust.bikram,
        title: 'Thapa Family Engagement',
        type: 'ENGAGEMENT',
        bs: '2083-09-18',
        ad: '2027-01-02',
        shift: 'EVENING',
        range: mkRange('2027-01-02', 16, 22),
        status: 'TENTATIVE_HOLD',
        guests: 160,
      },
    ];

    for (const r of reservations) {
      await client.query(
        `INSERT INTO venue_reservations (id, tenant_id, branch_id, hall_id, booking_code, customer_id, event_title, event_type, event_date_bs, event_date_ad, shift_type, event_range, status, hold_expires_at, guaranteed_guests, buffer_guests, assigned_manager_id, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::tstzrange, $13, $14, $15, 25, $16, $16)
         ON CONFLICT (id) DO NOTHING`,
        [
          r.id,
          IDS.everest,
          r.branch,
          r.hall,
          r.code,
          r.cust,
          r.title,
          r.type,
          r.bs,
          r.ad,
          r.shift,
          r.range,
          r.status,
          r.status === 'TENTATIVE_HOLD' ? '2026-12-28T12:15:00Z' : null,
          r.guests,
          IDS.ebManager,
        ],
      );
    }

    // Pending CRM Inquiries
    await client.query(
      `INSERT INTO venue_inquiries (id, tenant_id, branch_id, contact_name, phone, event_type, stage, source, preferred_date_bs, preferred_date_ad, preferred_shift, estimated_guests, estimated_value_paisa, assigned_to)
       VALUES
         ('65000000-0000-4000-8000-000000000001', $1, $2, 'Kabita & Niraj Joshi', '9841778899', 'WEDDING', 'SITE_VISIT', 'WEBSITE', '2083-10-15', $4, 'FULL_DAY', 450, 68000000, $3),
         ('65000000-0000-4000-8000-000000000002', $1, $2, 'Apex Tech Nepal', '9851224466', 'CORPORATE', 'QUOTATION', 'REFERRAL', '2083-10-08', $5, 'DAY', 220, 32000000, $3),
         ('65000000-0000-4000-8000-000000000003', $1, $2, 'Manisha Bhattarai', '9808334455', 'RECEPTION', 'INQUIRY', 'WHATSAPP', '2083-11-03', $6, 'EVENING', 300, 44000000, $3)
       ON CONFLICT (id) DO NOTHING`,
      [
        IDS.everest,
        IDS.ebBranchMain,
        IDS.ebManager,
        formatAdIso(bsToAd(2083, 10, 15)),
        formatAdIso(bsToAd(2083, 10, 8)),
        formatAdIso(bsToAd(2083, 11, 3)),
      ],
    );

    // Everest Invoices (note invoice #1 uses exact Section 15 fixture: 510k - 10k = 500k + 65k VAT = 565k)
    const ebInvoices = [
      {
        id: '70000000-0000-4000-8000-000000000001',
        cust: ebCust.anisha,
        custName: 'Anisha & Suman Shrestha',
        resId: '60000000-0000-4000-8000-000000000001',
        seq: 1,
        num: 'DEMO-2083/84-000001',
        bs: '2083-09-11',
        ad: '2026-12-26',
        due: '2027-01-10',
        sub: 51000000n,
        disc: 1000000n,
        tax: 50000000n,
        vat: 6500000n,
        grand: 56500000n,
      },
      {
        id: '70000000-0000-4000-8000-000000000002',
        cust: ebCust.nabil,
        custName: 'Nabil Corporate Events',
        resId: '60000000-0000-4000-8000-000000000002',
        seq: 2,
        num: 'DEMO-2083/84-000002',
        bs: '2083-09-05',
        ad: '2026-12-20',
        due: '2027-01-04',
        sub: 28000000n,
        disc: 0n,
        tax: 28000000n,
        vat: 3640000n,
        grand: 31640000n,
      },
      {
        id: '70000000-0000-4000-8000-000000000003',
        cust: ebCust.srijana,
        custName: 'Srijana Adhikari',
        resId: null,
        seq: 3,
        num: 'DEMO-2083/84-000003',
        bs: '2083-08-18',
        ad: '2026-12-04',
        due: '2026-12-19',
        sub: 34000000n,
        disc: 1500000n,
        tax: 32500000n,
        vat: 4225000n,
        grand: 36725000n,
      },
      {
        id: '70000000-0000-4000-8000-000000000004',
        cust: ebCust.prakash,
        custName: 'Prakash & Rojina Gurung',
        resId: '60000000-0000-4000-8000-000000000003',
        seq: 4,
        num: 'DEMO-2083/84-000004',
        bs: '2083-07-12',
        ad: '2026-10-29',
        due: '2026-11-13',
        sub: 62000000n,
        disc: 2000000n,
        tax: 60000000n,
        vat: 7800000n,
        grand: 67800000n,
      },
    ];

    for (const inv of ebInvoices) {
      await client.query(
        `INSERT INTO invoices (
           id, tenant_id, branch_id, fiscal_year_id, customer_id, status, compliance_mode, invoice_type, tax_point_mode,
           series_code, sequence_number, invoice_number, invoice_date_bs, invoice_date_ad, due_date_ad,
           payment_terms, reservation_id, subtotal_paisa, discount_paisa, taxable_paisa, exempt_paisa, vat_paisa,
           grand_total_paisa, amount_in_words, buyer_snapshot, seller_snapshot, issued_at, issued_by, created_by
         )
         VALUES (
           $1, $2, $3, $4, $5, 'ISSUED', 'DEMO', 'TAX_INVOICE', 'FULL_AT_INVOICE',
           'DEMO', $6, $7, $8, $9, $10,
           'Due within 15 days', $11, $12, $13, $14, 0, $15,
           $16, $17, $18::jsonb, $19::jsonb, $20, $21, $21
         )
         ON CONFLICT (id) DO NOTHING`,
        [
          inv.id,
          IDS.everest,
          IDS.ebBranchMain,
          IDS.ebFy2083,
          inv.cust,
          inv.seq,
          inv.num,
          inv.bs,
          inv.ad,
          inv.due,
          inv.resId,
          inv.sub.toString(),
          inv.disc.toString(),
          inv.tax.toString(),
          inv.vat.toString(),
          inv.grand.toString(),
          paisaToNepaliWords(inv.grand),
          JSON.stringify({ name: inv.custName }),
          JSON.stringify({ name: 'Everest Banquets & Hospitality Pvt. Ltd.', pan: '609845123' }),
          `${inv.ad}T08:00:00Z`,
          IDS.ebCashier,
        ],
      );
    }

    // Payments (clearly separated ledgers: RECEIVABLE_PAYMENT vs CUSTOMER_ADVANCE vs SECURITY_DEPOSIT)
    const ebPayments = [
      {
        id: '80000000-0000-4000-8000-000000000001',
        cust: ebCust.anisha,
        num: 'ADV-2083-0142',
        type: 'CUSTOMER_ADVANCE',
        method: 'BANK_TRANSFER',
        amt: 12000000n,
        bs: '2083-08-27',
        ad: '2026-12-13',
        resId: '60000000-0000-4000-8000-000000000001',
        allocInv: '70000000-0000-4000-8000-000000000001',
      },
      {
        id: '80000000-0000-4000-8000-000000000002',
        cust: ebCust.nabil,
        num: 'RCT-2083-0143',
        type: 'RECEIVABLE_PAYMENT',
        method: 'FONEPAY_QR',
        amt: 31640000n,
        bs: '2083-09-09',
        ad: '2026-12-24',
        resId: '60000000-0000-4000-8000-000000000002',
        allocInv: '70000000-0000-4000-8000-000000000002',
      },
      {
        id: '80000000-0000-4000-8000-000000000003',
        cust: ebCust.srijana,
        num: 'RCT-2083-0144',
        type: 'RECEIVABLE_PAYMENT',
        method: 'CASH',
        amt: 20000000n,
        bs: '2083-09-11',
        ad: '2026-12-26',
        resId: null,
        allocInv: '70000000-0000-4000-8000-000000000003',
      },
      {
        id: '80000000-0000-4000-8000-000000000004',
        cust: ebCust.prakash,
        num: 'DEP-2083-0031',
        type: 'SECURITY_DEPOSIT',
        method: 'ESEWA',
        amt: 5000000n,
        bs: '2083-09-10',
        ad: '2026-12-25',
        resId: '60000000-0000-4000-8000-000000000003',
        allocInv: null, // Refundable deposit is never allocated to receivable
      },
      {
        id: '80000000-0000-4000-8000-000000000005',
        cust: ebCust.prakash,
        num: 'RCT-2083-0120',
        type: 'RECEIVABLE_PAYMENT',
        method: 'BANK_TRANSFER',
        amt: 67800000n,
        bs: '2083-07-20',
        ad: '2026-11-06',
        resId: '60000000-0000-4000-8000-000000000003',
        allocInv: '70000000-0000-4000-8000-000000000004',
      },
    ];

    for (const p of ebPayments) {
      await client.query(
        `INSERT INTO payments (id, tenant_id, branch_id, fiscal_year_id, customer_id, receipt_number, ledger_type, method, amount_paisa, payment_date_bs, payment_date_ad, reference_no, reservation_id, recorded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $6, $12, $13)
         ON CONFLICT (id) DO NOTHING`,
        [
          p.id,
          IDS.everest,
          IDS.ebBranchMain,
          IDS.ebFy2083,
          p.cust,
          p.num,
          p.type,
          p.method,
          p.amt.toString(),
          p.bs,
          p.ad,
          p.resId,
          IDS.ebCashier,
        ],
      );
      if (p.allocInv) {
        await client.query(
          `INSERT INTO payment_allocations (id, tenant_id, payment_id, invoice_id, allocated_paisa, allocated_by)
           VALUES ($1, $2, $1, $3, $4, $5)
           ON CONFLICT (id) DO NOTHING`,
          [p.id, IDS.everest, p.allocInv, p.amt.toString(), IDS.ebCashier],
        );
      }
    }

    // Everest Direct & Overhead Expenses
    const ebExpenses = [
      ['90000000-0000-4000-8000-000000000001', 'Kalimati Fresh Mart', '60000000-0000-4000-8000-000000000001', '2083-09-10', '2026-12-25', 'FOOD', true, 14500000n],
      ['90000000-0000-4000-8000-000000000002', 'Bloom Nepal Decor', '60000000-0000-4000-8000-000000000001', '2083-09-11', '2026-12-26', 'DECORATION', true, 6200000n],
      ['90000000-0000-4000-8000-000000000003', 'Patan Sound & Lights', '60000000-0000-4000-8000-000000000001', '2083-09-11', '2026-12-26', 'SOUND_LIGHTING', true, 2800000n],
      ['90000000-0000-4000-8000-000000000004', 'Nepal Electricity Authority', null, '2083-09-04', '2026-12-19', 'UTILITIES', false, 4850000n],
    ] as const;

    for (const [id, vendor, resId, bs, ad, cat, isDirect, total] of ebExpenses) {
      await client.query(
        `INSERT INTO expenses (id, tenant_id, branch_id, fiscal_year_id, vendor_name, reservation_id, expense_date_bs, expense_date_ad, cost_category, is_direct_event_cost, subtotal_paisa, vat_paisa, total_paisa, payment_method, recorded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 0, $11, 'BANK_TRANSFER', $12)
         ON CONFLICT (id) DO NOTHING`,
        [id, IDS.everest, IDS.ebBranchMain, IDS.ebFy2083, vendor, resId, bs, ad, cat, isDirect, total.toString(), IDS.ebManager],
      );
    }

    // =========================================================================
    // 8. Himalaya Advisory Services Demo Records (core_billing ONLY, zero venue)
    // =========================================================================
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [IDS.himalaya]);
    const haCust = {
      hydro: '55000000-0000-4000-8000-000000000001',
      pokhara: '55000000-0000-4000-8000-000000000002',
    };

    await client.query(
      `INSERT INTO customers (id, tenant_id, code, name, customer_type, pan_vat_number, phone, email, address)
       VALUES
         ($1, $3, 'HA-001', 'Kathmandu Hydro Energy Ltd.', 'BUSINESS', '302998877', '01-4433221', 'finance@ktmhydro.example', 'Lazimpat, Kathmandu'),
         ($2, $3, 'HA-002', 'Pokhara Hospitality Group', 'BUSINESS', '304556677', '061-522110', 'accounts@pokharagroup.example', 'Lakeside, Pokhara')
       ON CONFLICT (id) DO NOTHING`,
      [haCust.hydro, haCust.pokhara, IDS.himalaya],
    );

    const haInvoices = [
      {
        id: '75000000-0000-4000-8000-000000000001',
        cust: haCust.hydro,
        custName: 'Kathmandu Hydro Energy Ltd.',
        seq: 1,
        num: 'DEMO-2083/84-000001',
        bs: '2083-09-02',
        ad: '2026-12-17',
        due: '2027-01-01',
        sub: 18000000n,
        vat: 2340000n,
        grand: 20340000n,
      },
      {
        id: '75000000-0000-4000-8000-000000000002',
        cust: haCust.pokhara,
        custName: 'Pokhara Hospitality Group',
        seq: 2,
        num: 'DEMO-2083/84-000002',
        bs: '2083-09-10',
        ad: '2026-12-25',
        due: '2027-01-09',
        sub: 9500000n,
        vat: 1235000n,
        grand: 10735000n,
      },
    ];

    for (const inv of haInvoices) {
      await client.query(
        `INSERT INTO invoices (
           id, tenant_id, branch_id, fiscal_year_id, customer_id, status, compliance_mode, invoice_type, tax_point_mode,
           series_code, sequence_number, invoice_number, invoice_date_bs, invoice_date_ad, due_date_ad,
           payment_terms, subtotal_paisa, discount_paisa, taxable_paisa, exempt_paisa, vat_paisa,
           grand_total_paisa, amount_in_words, buyer_snapshot, seller_snapshot, issued_at, issued_by, created_by
         )
         VALUES (
           $1, $2, $3, $4, $5, 'ISSUED', 'DEMO', 'TAX_INVOICE', 'FULL_AT_INVOICE',
           'DEMO', $6, $7, $8, $9, $10,
           'Due within 15 days', $11, 0, $11, 0, $12,
           $13, $14, $15::jsonb, $16::jsonb, $17, $18, $18
         )
         ON CONFLICT (id) DO NOTHING`,
        [
          inv.id,
          IDS.himalaya,
          IDS.haBranchMain,
          IDS.haFy2083,
          inv.cust,
          inv.seq,
          inv.num,
          inv.bs,
          inv.ad,
          inv.due,
          inv.sub.toString(),
          inv.vat.toString(),
          inv.grand.toString(),
          paisaToNepaliWords(inv.grand),
          JSON.stringify({ name: inv.custName }),
          JSON.stringify({ name: 'Himalaya Advisory Services Pvt. Ltd.', pan: '605432198' }),
          `${inv.ad}T09:00:00Z`,
          IDS.haOwner,
        ],
      );
    }

    await client.query(
      `INSERT INTO payments (id, tenant_id, branch_id, fiscal_year_id, customer_id, receipt_number, ledger_type, method, amount_paisa, payment_date_bs, payment_date_ad, reference_no, recorded_by)
       VALUES ('85000000-0000-4000-8000-000000000001', $1, $2, $3, $4, 'RCT-HA-0001', 'RECEIVABLE_PAYMENT', 'BANK_TRANSFER', 20340000, '2083-09-08', '2026-12-23', 'NBL-88412', $5)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.himalaya, IDS.haBranchMain, IDS.haFy2083, haCust.hydro, IDS.haOwner],
    );
    await client.query(
      `INSERT INTO payment_allocations (id, tenant_id, payment_id, invoice_id, allocated_paisa, allocated_by)
       VALUES ('85000000-0000-4000-8000-000000000001', $1, '85000000-0000-4000-8000-000000000001', '75000000-0000-4000-8000-000000000001', 20340000, $2)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.himalaya, IDS.haOwner],
    );
    await client.query(
      `INSERT INTO expenses (id, tenant_id, branch_id, fiscal_year_id, vendor_name, expense_date_bs, expense_date_ad, cost_category, is_direct_event_cost, subtotal_paisa, vat_paisa, total_paisa, payment_method, recorded_by)
       VALUES ('95000000-0000-4000-8000-000000000001', $1, $2, $3, 'Pulchowk Office Lease', '2083-09-01', '2026-12-16', 'OVERHEAD', FALSE, 4500000, 0, 4500000, 'BANK_TRANSFER', $4)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.himalaya, IDS.haBranchMain, IDS.haFy2083, IDS.haOwner],
    );

    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [IDS.everest]);
    await client.query(
      `INSERT INTO audit_logs (tenant_id, actor_user_id, action, entity_type, entity_id, metadata)
       SELECT $1::uuid, $2::uuid, 'SEED_INITIALIZED', 'tenant', $1::text, '{"mode":"DEMO","fy":"2083/84"}'::jsonb
       WHERE NOT EXISTS (SELECT 1 FROM audit_logs WHERE tenant_id = $1::uuid AND action = 'SEED_INITIALIZED')`,
      [IDS.everest, IDS.ebOwner],
    );

    await client.query('COMMIT');
    console.log('[seed] Successfully seeded DX Ledger demo tenants (Everest Banquets & Himalaya Advisory Services).');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    await client.end();
  }
}

seed().catch((err) => {
  console.error('[seed] Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
