import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';
import { nepalStartOfDayUtc } from '../lib/nepali-date';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

function mkRange(adIso: string, startHr: number, endHr: number) {
  const [y, m, d] = adIso.split('-').map(Number);
  const s = new Date(nepalStartOfDayUtc({ year: y!, month: m!, day: d! }).getTime() + startHr * 3600000);
  const e = new Date(nepalStartOfDayUtc({ year: y!, month: m!, day: d! }).getTime() + endHr * 3600000);
  return `[${s.toISOString()},${e.toISOString()})`;
}

async function seedPhase3() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') {
    throw new Error('Demo seed scripts are disabled in production.');
  }
  const migrationUrl = process.env.MIGRATION_DATABASE_URL;
  if (!migrationUrl) throw new Error('MIGRATION_DATABASE_URL is not set.');

  const client = new Client({ connectionString: migrationUrl });
  await client.connect();

  const EB = '10000000-0000-4000-8000-000000000001';
  const BR_MAIN = '20000000-0000-4000-8000-000000000001';
  const BR_JHM = '20000000-0000-4000-8000-000000000002';
  const MANAGER = '00000000-0000-4000-8000-000000000012';
  const CUST_BIKRAM = '50000000-0000-4000-8000-000000000004';
  const CUST_SRIJANA = '50000000-0000-4000-8000-000000000005';
  const HALL_SGB = '40000000-0000-4000-8000-000000000001';
  const HALL_ACH = '40000000-0000-4000-8000-000000000002';
  const HALL_MCT = '40000000-0000-4000-8000-000000000003';

  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [EB]);

    // 1. Enrich existing 3 Everest halls with Phase 3 capacities & buffers (preserve IDs/FKs!)
    await client.query(
      `UPDATE venue_halls SET seating_capacity = 600, floating_capacity = 800, parking_capacity = 120, setup_buffer_minutes = 60, cleanup_buffer_minutes = 60
       WHERE id = $1 AND seating_capacity IS NULL`,
      [HALL_SGB],
    );
    await client.query(
      `UPDATE venue_halls SET seating_capacity = 200, floating_capacity = 350, parking_capacity = 60, setup_buffer_minutes = 45, cleanup_buffer_minutes = 45
       WHERE id = $1 AND seating_capacity IS NULL`,
      [HALL_ACH],
    );
    await client.query(
      `UPDATE venue_halls SET seating_capacity = 300, floating_capacity = 400, parking_capacity = 40, setup_buffer_minutes = 60, cleanup_buffer_minutes = 60
       WHERE id = $1 AND seating_capacity IS NULL`,
      [HALL_MCT],
    );

    // 2. Branch-configurable shift definitions
    const shifts = [
      ['MORNING', 'Morning Shift', '06:00', '11:30', false, 1],
      ['DAY', 'Day Shift', '11:30', '16:30', false, 2],
      ['EVENING', 'Evening Shift', '16:30', '22:30', false, 3],
      ['FULL_DAY', 'Full Day', '06:00', '22:30', false, 4],
    ] as const;
    for (const br of [BR_MAIN, BR_JHM]) {
      for (const [code, label, st, en, over, sort] of shifts) {
        await client.query(
          `INSERT INTO venue_shift_configs (tenant_id, branch_id, code, label, start_time, end_time, spans_next_day, sort_order)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (tenant_id, branch_id, code) DO NOTHING`,
          [EB, br, code, label, st, en, over, sort],
        );
      }
    }

    // 3. Manually configured demo Lagan date annotations
    const lagans = [
      ['2083-09-14', '2026-12-29', 'Lagan (Demo Marker)', 'Manually configured auspicious wedding date marker.'],
      ['2083-10-08', '2027-01-22', 'Lagan (Demo Marker)', 'Peak Magh wedding window — verify against official calendar.'],
      ['2083-10-15', '2027-01-29', 'Lagan (Demo Marker)', 'Manually configured booking peak annotation.'],
    ] as const;
    for (const [bs, ad, label, notes] of lagans) {
      await client.query(
        `INSERT INTO venue_lagan_dates (tenant_id, date_bs, date_ad, label, notes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (tenant_id, date_ad) DO NOTHING`,
        [EB, bs, ad, label, notes, MANAGER],
      );
    }

    // 4. Enrich existing seeded bookings with realistic estimated totals & timelines (never overwrite settled ones)
    await client.query(
      `UPDATE venue_reservations SET estimated_guests = 400, estimated_total_paisa = 56500000
       WHERE id = '60000000-0000-4000-8000-000000000001' AND estimated_total_paisa = 0`,
    );
    await client.query(
      `UPDATE venue_reservations SET estimated_guests = 180, estimated_total_paisa = 31640000
       WHERE id = '60000000-0000-4000-8000-000000000002' AND estimated_total_paisa = 0`,
    );
    await client.query(
      `UPDATE venue_reservations SET estimated_guests = 550, estimated_total_paisa = 67800000
       WHERE id = '60000000-0000-4000-8000-000000000003' AND estimated_total_paisa = 0`,
    );
    await client.query(
      `UPDATE venue_reservations SET estimated_guests = 160, estimated_total_paisa = 24000000
       WHERE id = '60000000-0000-4000-8000-000000000004' AND estimated_total_paisa = 0`,
    );

    // Additional bookings: past completed, cancelled, and maintenance block
    const extraRes = [
      {
        id: '61000000-0000-4000-8000-000000000001',
        branch: BR_MAIN,
        hall: HALL_SGB,
        code: 'BK-2083-018',
        cust: CUST_SRIJANA,
        title: 'Adhikari Anniversary Gala',
        type: 'ANNIVERSARY',
        bs: '2083-08-20',
        ad: '2026-12-06',
        shift: 'EVENING',
        range: mkRange('2026-12-06', 17, 22),
        blocked: mkRange('2026-12-06', 16, 23),
        status: 'COMPLETED',
        guests: 250,
        est: 36725000,
      },
      {
        id: '61000000-0000-4000-8000-000000000002',
        branch: BR_MAIN,
        hall: HALL_ACH,
        code: 'BK-2083-029',
        cust: null,
        title: 'Annual HVAC & Lighting Maintenance',
        type: 'MAINTENANCE',
        bs: '2083-09-16',
        ad: '2026-12-31',
        shift: 'MORNING',
        range: mkRange('2026-12-31', 7, 11),
        blocked: mkRange('2026-12-31', 7, 11),
        status: 'MAINTENANCE_BLOCK',
        guests: 0,
        est: 0,
      },
      {
        id: '61000000-0000-4000-8000-000000000003',
        branch: BR_JHM,
        hall: HALL_MCT,
        code: 'BK-2083-021',
        cust: CUST_BIKRAM,
        title: 'Cancelled Corporate Mixer',
        type: 'CORPORATE',
        bs: '2083-09-02',
        ad: '2026-12-17',
        shift: 'EVENING',
        range: mkRange('2026-12-17', 17, 21),
        blocked: mkRange('2026-12-17', 16, 22),
        status: 'CANCELLED',
        guests: 120,
        est: 18000000,
      },
    ];

    for (const r of extraRes) {
      await client.query(
        `INSERT INTO venue_reservations (
           id, tenant_id, branch_id, hall_id, booking_code, customer_id, event_title, event_type,
           event_date_bs, event_date_ad, shift_type, event_range, blocked_range, status,
           estimated_guests, guaranteed_guests, buffer_guests, estimated_total_paisa,
           assigned_manager_id, created_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::tstzrange,$13::tstzrange,$14,$15,$15,15,$16,$17,$17)
         ON CONFLICT (id) DO NOTHING`,
        [
          r.id, EB, r.branch, r.hall, r.code, r.cust, r.title, r.type,
          r.bs, r.ad, r.shift, r.range, r.blocked, r.status,
          r.guests, r.est, MANAGER,
        ],
      );
      await client.query(
        `INSERT INTO venue_hall_allocations (tenant_id, reservation_id, hall_id, event_range, blocked_range, is_active)
         VALUES ($1, $2, $3, $4::tstzrange, $5::tstzrange, $6)
         ON CONFLICT (tenant_id, reservation_id, hall_id) DO NOTHING`,
        [EB, r.id, r.hall, r.range, r.blocked, r.status === 'MAINTENANCE_BLOCK'],
      );
    }

    // 5. Payment Milestones for BK-2083-024
    const msExists = await client.query(
      `SELECT 1 FROM venue_payment_milestones WHERE tenant_id = $1 AND reservation_id = '60000000-0000-4000-8000-000000000001' LIMIT 1`,
      [EB],
    );
    if (msExists.rowCount === 0) {
      await client.query(
        `INSERT INTO venue_payment_milestones (tenant_id, reservation_id, sort_order, title, milestone_type, percent_bps, amount_paisa, due_date_ad, due_date_bs)
         VALUES
           ($1, '60000000-0000-4000-8000-000000000001', 1, 'Booking Advance (25%)', 'PERCENT', 2500, 14125000, '2026-12-13', '2083-08-27'),
           ($1, '60000000-0000-4000-8000-000000000001', 2, 'Pre-Event Installment (50%)', 'PERCENT', 5000, 28250000, '2026-12-23', '2083-09-08'),
           ($1, '60000000-0000-4000-8000-000000000001', 3, 'Final Settlement (25%)', 'PERCENT', 2500, 14125000, '2026-12-27', '2083-09-12')`,
        [EB],
      );
    }

    // 6. Menu Catalogue Items
    const menuItems = [
      ['a3000000-0000-4000-8000-000000000001', 'Fresh Mint Lemonade', 'WELCOME_DRINK', true, 4500],
      ['a3000000-0000-4000-8000-000000000002', 'Paneer Tikka Skewers', 'VEG_STARTER', true, 14000],
      ['a3000000-0000-4000-8000-000000000003', 'Mustang Aloo Sadheko', 'VEG_STARTER', true, 8500],
      ['a3000000-0000-4000-8000-000000000004', 'Chicken Sekuwa', 'NON_VEG_STARTER', false, 18000],
      ['a3000000-0000-4000-8000-000000000005', 'Mutton Taas', 'NON_VEG_STARTER', false, 26000],
      ['a3000000-0000-4000-8000-000000000006', 'Dal Makhani & Shahi Paneer', 'MAIN_COURSE', true, 22000],
      ['a3000000-0000-4000-8000-000000000007', 'Classic Nepali Mutton Curry', 'MAIN_COURSE', false, 31000],
      ['a3000000-0000-4000-8000-000000000008', 'Jeera Pulao & Butter Naan', 'RICE_BREAD', true, 9500],
      ['a3000000-0000-4000-8000-000000000009', 'Garden Green Salad Bar', 'SALAD', true, 4000],
      ['a3000000-0000-4000-8000-000000000010', 'Hot Gulab Jamun & Kheer', 'DESSERT', true, 7500],
      ['a3000000-0000-4000-8000-000000000011', 'Live Chaat Counter', 'LIVE_COUNTER', true, 12000],
      ['a3000000-0000-4000-8000-000000000012', 'Espresso & Masala Chiya', 'BEVERAGE', true, 3500],
    ] as const;

    for (const [id, name, cat, isVeg, cost] of menuItems) {
      await client.query(
        `INSERT INTO venue_menu_items (id, tenant_id, name, category, is_veg, estimated_cost_paisa)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO NOTHING`,
        [id, EB, name, cat, isVeg, cost],
      );
    }

    // 7. Versioned Packages (Silver, Gold, Platinum)
    const pkgs = [
      ['b3000000-0000-4000-8000-000000000001', 'PKG-SLV', 'SILVER', 'Silver Celebration Package', 110000, 150, 'Welcome drink, 2 starters, veg/chicken mains, dessert'],
      ['b3000000-0000-4000-8000-000000000002', 'PKG-GLD', 'GOLD', 'Gold Royal Wedding Package', 145000, 200, 'Welcome drinks, 4 starters, mutton & paneer mains, live chaat, desserts'],
      ['b3000000-0000-4000-8000-000000000003', 'PKG-PLT', 'PLATINUM', 'Platinum Grand Banquet', 195000, 300, 'Full live counters, premium mutton taas, mocktail bar, stage setup included'],
    ] as const;

    for (const [id, code, tier, name, price, minG, desc] of pkgs) {
      await client.query(
        `INSERT INTO venue_packages (id, tenant_id, code, tier, name, description, current_version_no)
         VALUES ($1, $2, $3, $4, $5, $6, 1)
         ON CONFLICT (id) DO NOTHING`,
        [id, EB, code, tier, name, desc],
      );
      await client.query(
        `INSERT INTO venue_package_versions (
           tenant_id, package_id, version_no, per_plate_price_paisa, min_guests,
           included_menu_item_ids, included_menu_snapshot, included_services, effective_from, created_by
         ) VALUES (
           $1, $2, 1, $3, $4,
           '["a3000000-0000-4000-8000-000000000001","a3000000-0000-4000-8000-000000000002","a3000000-0000-4000-8000-000000000004","a3000000-0000-4000-8000-000000000006","a3000000-0000-4000-8000-000000000008","a3000000-0000-4000-8000-000000000010"]'::jsonb,
           '[{"name":"Fresh Mint Lemonade","category":"WELCOME_DRINK","isVeg":true},{"name":"Paneer Tikka Skewers","category":"VEG_STARTER","isVeg":true},{"name":"Chicken Sekuwa","category":"NON_VEG_STARTER","isVeg":false},{"name":"Dal Makhani & Shahi Paneer","category":"MAIN_COURSE","isVeg":true},{"name":"Jeera Pulao & Butter Naan","category":"RICE_BREAD","isVeg":true},{"name":"Hot Gulab Jamun & Kheer","category":"DESSERT","isVeg":true}]'::jsonb,
           '["Basic Hall Setup","Table Linens","Service Staff","Backup Lighting"]'::jsonb,
           '2026-07-16', $5
         ) ON CONFLICT (tenant_id, package_id, version_no) DO NOTHING`,
        [EB, id, price, minG, MANAGER],
      );
    }

    // 8. Flag & Seed Venue Add-ons directly in Phase 2 catalog_items
    await client.query(
      `UPDATE catalog_items SET is_venue_addon = TRUE, pricing_method = 'FIXED'
       WHERE tenant_id = $1 AND sku IN ('DEC-STG', 'SVC-SND', 'ADD-CHT')`,
      [EB],
    );
    await client.query(
      `UPDATE catalog_items SET is_venue_addon = TRUE, pricing_method = 'PER_HOUR'
       WHERE tenant_id = $1 AND sku = 'ADD-GEN'`,
      [EB],
    );
    await client.query(
      `INSERT INTO catalog_items (id, tenant_id, sku, name, category, item_type, unit, pricing_method, is_venue_addon, selling_price_paisa, purchase_cost_paisa, tax_class, description)
       VALUES
         ('c1000000-0000-4000-8000-000000000010', $1, 'ADD-DJ', 'DJ & Pro Sound Rig', 'Entertainment', 'ADDON', 'Event', 'FIXED', TRUE, 2200000, 1100000, 'TAXABLE_13', 'DJ console, moving heads, and line-array sound'),
         ('c1000000-0000-4000-8000-000000000011', $1, 'ADD-PHV', 'Photography & Drone Videography', 'Media', 'ADDON', 'Package', 'FIXED', TRUE, 6500000, 3800000, 'TAXABLE_13', 'Full-day coverage with edited highlight film'),
         ('c1000000-0000-4000-8000-000000000012', $1, 'ADD-OVT', 'Hall Overtime Extension', 'Venue', 'ADDON', 'Hours', 'PER_HOUR', TRUE, 1500000, 400000, 'TAXABLE_13', 'Extended evening event hour beyond 22:30'),
         ('c1000000-0000-4000-8000-000000000013', $1, 'ADD-VAL', 'Valet Parking Team', 'Operations', 'ADDON', 'Event', 'FIXED', TRUE, 1200000, 750000, 'TAXABLE_13', '6 uniformed valet drivers with key desk')
       ON CONFLICT (id) DO NOTHING`,
      [EB],
    );

    // 9. Sample BEOs (1 Approved for BK-2083-024, 1 Draft for BK-2083-025)
    await client.query(
      `INSERT INTO venue_beos (
         id, tenant_id, reservation_id, beo_number, version_no, status,
         guaranteed_guests, buffer_guests, veg_count, non_veg_count,
         menu_sections, food_prep_notes, dietary_notes, decoration_notes, seating_arrangement,
         service_timings, floor_notes, operational_checklist, special_requirements,
         approved_by, approved_at, created_by
       ) VALUES (
         'f1000000-0000-4000-8000-000000000001', $1, '60000000-0000-4000-8000-000000000001', 'BEO-BK-2083-024', 1, 'APPROVED',
         400, 25, 160, 240,
         '[{"category":"Welcome Drinks","items":["Fresh Mint Lemonade"]},{"category":"Starters","items":["Paneer Tikka","Chicken Sekuwa","Live Chaat Counter"]},{"category":"Main Course","items":["Dal Makhani","Shahi Paneer","Mutton Curry","Jeera Pulao","Butter Naan"]},{"category":"Dessert","items":["Hot Gulab Jamun","Kheer"]}]'::jsonb,
         'Start tandoor firing by 15:30. Keep live chaat station replenished continuously until 20:30.',
         'Separate vegetarian counter clearly labeled. Nut-free kheer tray reserved for head table.',
         'Ivory & forest-green floral backdrop on main stage with warm LED uplighting. Bridal room ready by 14:00.',
         'Round tables (8 pax/table) with reserved VIP front row (40 seats).',
         '[{"time":"14:00","task":"Decoration handover & bridal room ready"},{"time":"16:00","task":"Welcome drinks & starters live"},{"time":"18:30","task":"Main dinner buffet opens"},{"time":"21:30","task":"Dessert & coffee last call"}]'::jsonb,
         'Assign 18 uniformed stewards + 2 floor captains.',
         '[{"label":"Verify generator fuel 100%","department":"Management","done":true},{"label":"Set separate veg/non-veg buffet lines","department":"Kitchen","done":true},{"label":"Floral arch lighting check","department":"Decoration","done":false}]'::jsonb,
         'VIP parking reserved for 12 bride/groom family cars near main porch.',
         $2, NOW(), $2
       ) ON CONFLICT (id) DO NOTHING`,
      [EB, MANAGER],
    );

    // 10. Link 1 existing Everest expense (if present) or insert direct event expenses for realistic profitability
    await client.query(
      `INSERT INTO expenses (
         id, tenant_id, branch_id, fiscal_year_id, reservation_id, vendor_name, bill_number,
         expense_date_bs, expense_date_ad, cost_category, is_direct_event_cost,
         approval_status, payment_status, subtotal_paisa, vat_paisa, total_paisa, payment_method, notes, recorded_by
       ) VALUES
         ('f3000000-0000-4000-8000-000000000001', $1, $2, '30000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000001', 'Kalimati Fresh Mart', 'EB-EVT-024-F', '2083-09-10', '2026-12-25', 'FOOD', TRUE, 'APPROVED', 'PAID', 19500000, 0, 19500000, 'BANK_TRANSFER', 'Direct catering ingredients for BK-2083-024', $3),
         ('f3000000-0000-4000-8000-000000000002', $1, $2, '30000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000001', 'Bloom Nepal Decor', 'EB-EVT-024-D', '2083-09-11', '2026-12-26', 'DECORATION', TRUE, 'APPROVED', 'PAID', 4200000, 546000, 4746000, 'BANK_TRANSFER', 'Stage florals & draping for BK-2083-024', $3),
         ('f3000000-0000-4000-8000-000000000003', $1, $2, '30000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000001', 'Freelance Banquet Crew', 'EB-EVT-024-S', '2083-09-11', '2026-12-26', 'EVENT_STAFF', TRUE, 'APPROVED', 'PAID', 2800000, 0, 2800000, 'CASH', '16 freelance stewards & parking helpers', $3)
       ON CONFLICT (id) DO NOTHING`,
      [EB, BR_MAIN, MANAGER],
    );

    // 11. Sample inquiries spanning CRM pipeline stages
    const inquiries = [
      ['a4000000-0000-4000-8000-000000000001', 'Ramesh & Kabita KC', '9841223344', 'WEDDING', 'INQUIRY', 'WHATSAPP', '2027-01-22', '2083-10-08', 'FULL_DAY', 450, 68000000],
      ['a4000000-0000-4000-8000-000000000002', 'Sita Rai', '9851228899', 'BRATABANDHA', 'SITE_VISIT', 'WALK_IN', '2027-01-29', '2083-10-15', 'DAY', 220, 31000000],
      ['a4000000-0000-4000-8000-000000000003', 'Nepal FinTech Summit', '01-4433221', 'CONFERENCE', 'NEGOTIATION', 'WEBSITE', '2027-01-12', '2083-09-28', 'FULL_DAY', 300, 49000000],
    ] as const;

    for (const [id, name, phone, evType, stage, src, ad, bs, shift, guests, estVal] of inquiries) {
      await client.query(
        `INSERT INTO venue_inquiries (
           id, tenant_id, branch_id, interested_hall_id, contact_name, phone, event_type,
           stage, source, preferred_date_ad, preferred_date_bs, preferred_shift,
           estimated_guests, estimated_value_paisa, assigned_to, notes
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
         ON CONFLICT (id) DO NOTHING`,
        [id, EB, BR_MAIN, HALL_SGB, name, phone, evType, stage, src, ad, bs, shift, guests, estVal, MANAGER, `Demo ${stage} inquiry.`],
      );
    }

    // 12. Ensure existing Everest bookings show up under BK-2083-024..027 cleanly in booking history
    const bkRes = await client.query<{ id: string; status: string }>(`SELECT id, status FROM venue_reservations WHERE tenant_id = $1`, [EB]);
    for (const r of bkRes.rows) {
      const hCount = await client.query(`SELECT 1 FROM venue_booking_history WHERE tenant_id = $1 AND reservation_id = $2 LIMIT 1`, [EB, r.id]);
      if (hCount.rowCount === 0) {
        await client.query(
          `INSERT INTO venue_booking_history (tenant_id, reservation_id, action, from_status, to_status, actor_user_id, reason)
           VALUES ($1, $2, 'SEEDED_INITIAL_STATE', NULL, $3, $4, 'Initial demo record')`,
          [EB, r.id, r.status, MANAGER],
        );
      }
    }

    await client.query('COMMIT');
    console.log('[seed:phase3] Successfully seeded Phase 3 Everest Banquets demo records.');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    await client.end();
  }
}

seedPhase3().catch((err) => {
  console.error('[seed:phase3] Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
