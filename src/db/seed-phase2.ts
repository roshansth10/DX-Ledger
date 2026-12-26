import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';
import { paisaToNepaliWords } from '../lib/amount-in-words';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

async function seedPhase2() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') {
    throw new Error('Demo seed scripts are disabled in production.');
  }
  const migrationUrl = process.env.MIGRATION_DATABASE_URL;
  if (!migrationUrl) throw new Error('MIGRATION_DATABASE_URL is not set.');

  const client = new Client({ connectionString: migrationUrl });
  await client.connect();

  const IDS = {
    everest: '10000000-0000-4000-8000-000000000001',
    himalaya: '10000000-0000-4000-8000-000000000002',
    ebBranchMain: '20000000-0000-4000-8000-000000000001',
    haBranchMain: '20000000-0000-4000-8000-000000000011',
    ebFy2083: '30000000-0000-4000-8000-000000000002',
    haFy2083: '30000000-0000-4000-8000-000000000011',
    ebCashier: '00000000-0000-4000-8000-000000000013',
    haOwner: '00000000-0000-4000-8000-000000000021',
    ebCustAnisha: '50000000-0000-4000-8000-000000000001',
    haCustHydro: '55000000-0000-4000-8000-000000000001',
  };

  try {
    await client.query('BEGIN');

    // 1. Expense Categories (both tenants)
    const cats = [
      ['RENT', 'Rent'],
      ['UTILITIES', 'Utilities'],
      ['SALARIES', 'Salaries'],
      ['TRANSPORT', 'Transportation'],
      ['FOOD', 'Food Supplies'],
      ['MARKETING', 'Marketing'],
      ['INTERNET', 'Internet'],
      ['OFFICE', 'Office Expenses'],
      ['DECORATION', 'Decoration'],
      ['SOUND_LIGHTING', 'Sound & Lighting'],
    ] as const;

    for (const tid of [IDS.everest, IDS.himalaya]) {
      for (const [code, name] of cats) {
        await client.query(
          `INSERT INTO expense_categories (tenant_id, code, name)
           VALUES ($1, $2, $3)
           ON CONFLICT (tenant_id, code) DO NOTHING`,
          [tid, code, name],
        );
      }
    }

    // 2. Everest Banquets Catalogue Items
    const ebCatalog = [
      ['c1000000-0000-4000-8000-000000000001', 'BNQ-STD', 'Banquet package', 'Packages', 'PACKAGE', 'Plates', 120000, 68000, 'TAXABLE_13', 'Venue (hall) with basic setup & dinner buffet'],
      ['c1000000-0000-4000-8000-000000000002', 'DEC-STG', 'Stage decoration', 'Decoration', 'ADDON', 'Unit', 2500000, 1200000, 'TAXABLE_13', 'Stage setup with backdrop, floral and lighting'],
      ['c1000000-0000-4000-8000-000000000003', 'SVC-SND', 'Additional service', 'Services', 'SERVICE', 'Unit', 500000, 200000, 'TAXABLE_13', 'Sound, MC and event coordination'],
      ['c1000000-0000-4000-8000-000000000004', 'ADD-GEN', 'Generator backup', 'Utilities', 'ADDON', 'Hours', 350000, 180000, 'TAXABLE_13', 'Diesel backup power per hour'],
      ['c1000000-0000-4000-8000-000000000005', 'ADD-CHT', 'Live chaat counter', 'Catering', 'ADDON', 'Packages', 1800000, 900000, 'TAXABLE_13', 'Street-style live chaat counter for 200 guests'],
      ['c1000000-0000-4000-8000-000000000006', 'PLT-VEG', 'Vegetarian lunch plate', 'Catering', 'PRODUCT', 'Plates', 95000, 52000, 'EXEMPT', 'Standard vegetarian meal plate (demo exempt example)'],
    ] as const;

    for (const [id, sku, name, cat, type, unit, sell, cost, tax, desc] of ebCatalog) {
      await client.query(
        `INSERT INTO catalog_items (id, tenant_id, sku, name, category, item_type, unit, selling_price_paisa, purchase_cost_paisa, tax_class, description)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (id) DO NOTHING`,
        [id, IDS.everest, sku, name, cat, type, unit, sell, cost, tax, desc],
      );
    }

    // 3. Himalaya Advisory Services Catalogue Items
    const haCatalog = [
      ['c2000000-0000-4000-8000-000000000001', 'ADV-RET', 'Financial advisory retainer', 'Advisory', 'SERVICE', 'Services', 12000000, null, 'TAXABLE_13', 'Monthly CFO advisory & reporting support'],
      ['c2000000-0000-4000-8000-000000000002', 'TAX-HRS', 'Tax consultation hour', 'Tax', 'SERVICE', 'Hours', 850000, null, 'TAXABLE_13', 'Nepal VAT / Income Tax compliance advisory'],
      ['c2000000-0000-4000-8000-000000000003', 'RPT-FSB', 'Feasibility study report', 'Reports', 'SERVICE', 'Packages', 25000000, null, 'TAXABLE_13', 'Bankable DPR & financial projections'],
      ['c2000000-0000-4000-8000-000000000004', 'CORP-REG', 'Corporate filing service', 'Compliance', 'SERVICE', 'Services', 1500000, null, 'EXEMPT', 'Statutory registration support fee (demo exempt example)'],
    ] as const;

    for (const [id, sku, name, cat, type, unit, sell, cost, tax, desc] of haCatalog) {
      await client.query(
        `INSERT INTO catalog_items (id, tenant_id, sku, name, category, item_type, unit, selling_price_paisa, purchase_cost_paisa, tax_class, description)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (id) DO NOTHING`,
        [id, IDS.himalaya, sku, name, cat, type, unit, sell, cost, tax, desc],
      );
    }

    // 4. Vendors (both tenants)
    await client.query(
      `INSERT INTO vendors (id, tenant_id, code, name, contact_person, phone, address, pan_vat_number, payment_terms_days)
       VALUES
         ('d1000000-0000-4000-8000-000000000001', $1, 'V-001', 'Kalimati Fresh Mart', 'Hari Prasad', '01-4281122', 'Kalimati, Kathmandu', '301112233', 15),
         ('d1000000-0000-4000-8000-000000000002', $1, 'V-002', 'Bloom Nepal Decor', 'Rina Shrestha', '9841556677', 'Kupandole, Lalitpur', '302223344', 30),
         ('d1000000-0000-4000-8000-000000000003', $1, 'V-003', 'Patan Sound & Lights', 'Binod Shakya', '9851334455', 'Lagankhel, Lalitpur', '303334455', 15),
         ('d2000000-0000-4000-8000-000000000001', $2, 'HV-001', 'Pulchowk Tech Supplies', 'Suresh KC', '01-5534455', 'Pulchowk, Lalitpur', '304445566', 15),
         ('d2000000-0000-4000-8000-000000000002', $2, 'HV-002', 'WorldLink Enterprise', 'Billing Desk', '01-5970050', 'Jawalakhel, Lalitpur', '300012345', 30)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.everest, IDS.himalaya],
    );

    // 5. One realistic DRAFT invoice per tenant with full line items (matches Section 15 fixture on Everest!)
    const ebDraftId = '71000000-0000-4000-8000-000000000001';
    const ebDraftExists = await client.query('SELECT 1 FROM invoices WHERE id = $1', [ebDraftId]);
    if (ebDraftExists.rowCount === 0) {
      await client.query(
        `INSERT INTO invoices (
           id, tenant_id, branch_id, fiscal_year_id, customer_id, status, compliance_mode, invoice_type, pricing_mode,
           tax_point_mode, invoice_date_bs, invoice_date_ad, due_date_ad, payment_terms, reference_code, notes,
           invoice_discount_type, invoice_discount_value, subtotal_paisa, discount_paisa, taxable_paisa, exempt_paisa,
           vat_paisa, grand_total_paisa, amount_in_words, buyer_snapshot, seller_snapshot, created_by
         )
         VALUES (
           $1, $2, $3, $4, $5, 'DRAFT', 'DEMO', 'TAX_INVOICE', 'TAX_EXCLUSIVE',
           'FULL_AT_INVOICE', '2083-09-11', '2026-12-26', '2027-01-10', 'Due within 15 days', 'BK-2083-024',
           'Balance to be settled within 15 days from the invoice date. Thank you for choosing Everest Banquets.',
           'FIXED', 1000000, 51000000, 1000000, 50000000, 0,
           6500000, 56500000, $6,
           '{"name":"Anisha & Suman Shrestha","address":"Baneshwor, Kathmandu","phone":"9841223344"}'::jsonb,
           '{"name":"Everest Banquets & Hospitality Pvt. Ltd.","pan":"609845123","address":"Tinkune, Kathmandu"}'::jsonb,
           $7
         )`,
        [
          ebDraftId,
          IDS.everest,
          IDS.ebBranchMain,
          IDS.ebFy2083,
          IDS.ebCustAnisha,
          paisaToNepaliWords(56500000n),
          IDS.ebCashier,
        ],
      );

      await client.query(
        `INSERT INTO invoice_items (
           tenant_id, invoice_id, catalog_item_id, sort_order, title, description, unit,
           quantity_milli, rate_paisa, line_discount_type, line_discount_value, line_discount_paisa,
           allocated_invoice_discount_paisa, tax_class, tax_rate_bps,
           line_subtotal_paisa, line_taxable_paisa, line_vat_paisa, line_total_paisa
         ) VALUES
           ($1, $2, 'c1000000-0000-4000-8000-000000000001', 1, 'Banquet package', 'Venue (hall) with basic setup', 'Plates', 400000, 120000, 'FIXED', 0, 0, 941176, 'TAXABLE_13', 1300, 48000000, 47058824, 6117647, 53176471),
           ($1, $2, 'c1000000-0000-4000-8000-000000000002', 2, 'Stage decoration', 'Stage setup with backdrop, floral and lighting', 'Unit', 1000, 2500000, 'FIXED', 0, 0, 49020, 'TAXABLE_13', 1300, 2500000, 2450980, 318627, 2769607),
           ($1, $2, 'c1000000-0000-4000-8000-000000000003', 3, 'Additional service', 'Sound, MC and event coordination', 'Unit', 1000, 500000, 'FIXED', 0, 0, 9804, 'TAXABLE_13', 1300, 500000, 490196, 63726, 553922)`,
        [IDS.everest, ebDraftId],
      );
    }

    const haDraftId = '76000000-0000-4000-8000-000000000001';
    const haDraftExists = await client.query('SELECT 1 FROM invoices WHERE id = $1', [haDraftId]);
    if (haDraftExists.rowCount === 0) {
      await client.query(
        `INSERT INTO invoices (
           id, tenant_id, branch_id, fiscal_year_id, customer_id, status, compliance_mode, invoice_type, pricing_mode,
           tax_point_mode, invoice_date_bs, invoice_date_ad, due_date_ad, payment_terms, notes,
           invoice_discount_type, invoice_discount_value, subtotal_paisa, discount_paisa, taxable_paisa, exempt_paisa,
           vat_paisa, grand_total_paisa, amount_in_words, buyer_snapshot, seller_snapshot, created_by
         )
         VALUES (
           $1, $2, $3, $4, $5, 'DRAFT', 'DEMO', 'TAX_INVOICE', 'TAX_EXCLUSIVE',
           'FULL_AT_INVOICE', '2083-09-11', '2026-12-26', '2027-01-10', 'Due within 15 days',
           'Draft Q3 advisory retainer.',
           'FIXED', 0, 13700000, 0, 13700000, 0,
           1781000, 15481000, $6,
           '{"name":"Kathmandu Hydro Energy Ltd.","pan":"302998877","address":"Lazimpat, Kathmandu"}'::jsonb,
           '{"name":"Himalaya Advisory Services Pvt. Ltd.","pan":"605432198","address":"Pulchowk, Lalitpur"}'::jsonb,
           $7
         )`,
        [
          haDraftId,
          IDS.himalaya,
          IDS.haBranchMain,
          IDS.haFy2083,
          IDS.haCustHydro,
          paisaToNepaliWords(15481000n),
          IDS.haOwner,
        ],
      );

      await client.query(
        `INSERT INTO invoice_items (
           tenant_id, invoice_id, catalog_item_id, sort_order, title, description, unit,
           quantity_milli, rate_paisa, line_discount_type, line_discount_value, line_discount_paisa,
           allocated_invoice_discount_paisa, tax_class, tax_rate_bps,
           line_subtotal_paisa, line_taxable_paisa, line_vat_paisa, line_total_paisa
         ) VALUES
           ($1, $2, 'c2000000-0000-4000-8000-000000000001', 1, 'Financial advisory retainer', 'Monthly CFO advisory & reporting support', 'Services', 1000, 12000000, 'FIXED', 0, 0, 0, 'TAXABLE_13', 1300, 12000000, 12000000, 1560000, 13560000),
           ($1, $2, 'c2000000-0000-4000-8000-000000000002', 2, 'Tax consultation hour', 'VAT review session', 'Hours', 2000, 850000, 'FIXED', 0, 0, 0, 'TAXABLE_13', 1300, 1700000, 1700000, 221000, 1921000)`,
        [IDS.himalaya, haDraftId],
      );
    }

    // 6. Phase 2B: Sample Quotations (both tenants) + 1 unallocated CUSTOMER_ADVANCE on Everest Banquets
    const ebQuote1 = '91000000-0000-4000-8000-000000000001';
    const ebQuote1Exists = await client.query('SELECT 1 FROM quotations WHERE id = $1', [ebQuote1]);
    if (ebQuote1Exists.rowCount === 0) {
      await client.query(
        `INSERT INTO quotations (
           id, tenant_id, branch_id, fiscal_year_id, customer_id, quote_number, status, pricing_mode,
           quote_date_bs, quote_date_ad, valid_until_ad, invoice_discount_type, invoice_discount_value,
           subtotal_paisa, discount_paisa, taxable_paisa, exempt_paisa, vat_paisa, grand_total_paisa,
           terms, notes, created_by
         ) VALUES (
           $1, $2, $3, $4, $5, 'QT-2083/84-0001', 'SENT', 'TAX_EXCLUSIVE',
           '2083-09-08', '2026-12-23', '2027-01-07', 'FIXED', 500000,
           38500000, 500000, 38000000, 0, 4940000, 42940000,
           'Valid for 15 days. 30% booking advance required to confirm hall.',
           'Estimated winter reception package for 300 guests.', $6
         )`,
        [ebQuote1, IDS.everest, IDS.ebBranchMain, IDS.ebFy2083, '50000000-0000-4000-8000-000000000004', IDS.ebCashier],
      );
      await client.query(
        `INSERT INTO quotation_items (
           tenant_id, quotation_id, catalog_item_id, sort_order, title, description, unit,
           quantity_milli, rate_paisa, line_discount_type, line_discount_value, line_discount_paisa,
           tax_class, line_subtotal_paisa, line_vat_paisa, line_total_paisa
         ) VALUES
           ($1, $2, 'c1000000-0000-4000-8000-000000000001', 1, 'Banquet package', 'Standard dinner buffet for 300 guests', 'Plates', 300000, 120000, 'FIXED', 0, 0, 'TAXABLE_13', 36000000, 4680000, 40680000),
           ($1, $2, 'c1000000-0000-4000-8000-000000000002', 2, 'Stage decoration', 'Floral stage setup', 'Unit', 1000, 2500000, 'FIXED', 0, 0, 'TAXABLE_13', 2500000, 325000, 2825000)`,
        [IDS.everest, ebQuote1],
      );
    }

    const ebQuote2 = '91000000-0000-4000-8000-000000000002';
    const ebQuote2Exists = await client.query('SELECT 1 FROM quotations WHERE id = $1', [ebQuote2]);
    if (ebQuote2Exists.rowCount === 0) {
      await client.query(
        `INSERT INTO quotations (
           id, tenant_id, branch_id, fiscal_year_id, customer_id, quote_number, status, pricing_mode,
           quote_date_bs, quote_date_ad, valid_until_ad, invoice_discount_type, invoice_discount_value,
           subtotal_paisa, discount_paisa, taxable_paisa, exempt_paisa, vat_paisa, grand_total_paisa,
           terms, notes, created_by
         ) VALUES (
           $1, $2, $3, $4, $5, 'QT-2083/84-0002', 'ACCEPTED', 'TAX_EXCLUSIVE',
           '2083-09-10', '2026-12-25', '2027-01-09', 'FIXED', 0,
           23000000, 0, 23000000, 0, 2990000, 25990000,
           'Includes live chaat counter and generator backup.',
           'Ready to convert to invoice draft.', $6
         )`,
        [ebQuote2, IDS.everest, IDS.ebBranchMain, IDS.ebFy2083, '50000000-0000-4000-8000-000000000005', IDS.ebCashier],
      );
      await client.query(
        `INSERT INTO quotation_items (
           tenant_id, quotation_id, catalog_item_id, sort_order, title, description, unit,
           quantity_milli, rate_paisa, line_discount_type, line_discount_value, line_discount_paisa,
           tax_class, line_subtotal_paisa, line_vat_paisa, line_total_paisa
         ) VALUES
           ($1, $2, 'c1000000-0000-4000-8000-000000000001', 1, 'Banquet package', 'Evening gathering for 170 guests', 'Plates', 170000, 120000, 'FIXED', 0, 0, 'TAXABLE_13', 20400000, 2652000, 23052000),
           ($1, $2, 'c1000000-0000-4000-8000-000000000005', 2, 'Live chaat counter', 'Street-style live counter', 'Packages', 1000, 1800000, 'FIXED', 0, 0, 'TAXABLE_13', 1800000, 234000, 2034000),
           ($1, $2, 'c1000000-0000-4000-8000-000000000003', 3, 'Additional service', 'Sound & MC', 'Unit', 1000, 800000, 'FIXED', 0, 0, 'TAXABLE_13', 800000, 104000, 904000)`,
        [IDS.everest, ebQuote2],
      );
    }

    const haQuote1 = '96000000-0000-4000-8000-000000000001';
    const haQuote1Exists = await client.query('SELECT 1 FROM quotations WHERE id = $1', [haQuote1]);
    if (haQuote1Exists.rowCount === 0) {
      await client.query(
        `INSERT INTO quotations (
           id, tenant_id, branch_id, fiscal_year_id, customer_id, quote_number, status, pricing_mode,
           quote_date_bs, quote_date_ad, valid_until_ad, invoice_discount_type, invoice_discount_value,
           subtotal_paisa, discount_paisa, taxable_paisa, exempt_paisa, vat_paisa, grand_total_paisa,
           terms, notes, created_by
         ) VALUES (
           $1, $2, $3, $4, $5, 'QT-2083/84-0001', 'ACCEPTED', 'TAX_EXCLUSIVE',
           '2083-09-09', '2026-12-24', '2027-01-15', 'FIXED', 0,
           25000000, 0, 25000000, 0, 3250000, 28250000,
           '50% mobilization fee upon signing engagement letter.',
           'Bankable feasibility study proposal.', $6
         )`,
        [haQuote1, IDS.himalaya, IDS.haBranchMain, IDS.haFy2083, IDS.haCustHydro, IDS.haOwner],
      );
      await client.query(
        `INSERT INTO quotation_items (
           tenant_id, quotation_id, catalog_item_id, sort_order, title, description, unit,
           quantity_milli, rate_paisa, line_discount_type, line_discount_value, line_discount_paisa,
           tax_class, line_subtotal_paisa, line_vat_paisa, line_total_paisa
         ) VALUES
           ($1, $2, 'c2000000-0000-4000-8000-000000000003', 1, 'Feasibility study report', 'Bankable DPR & financial projections', 'Packages', 1000, 25000000, 'FIXED', 0, 0, 'TAXABLE_13', 25000000, 3250000, 28250000)`,
        [IDS.himalaya, haQuote1],
      );
    }

    // One unallocated customer advance on Everest Banquets for Anisha & Suman Shrestha (shows immediately in Draft Invoice Linked Payments)
    await client.query(
      `INSERT INTO payments (
         id, tenant_id, branch_id, fiscal_year_id, customer_id, receipt_number, ledger_type, method,
         amount_paisa, tax_already_accounted, payment_date_bs, payment_date_ad, reference_no, notes, recorded_by
       ) VALUES (
         '81000000-0000-4000-8000-000000000001', $1, $2, $3, $4, 'ADV-2083-0190', 'CUSTOMER_ADVANCE', 'BANK_TRANSFER',
         12000000, FALSE, '2083-09-10', '2026-12-25', 'NABIL-TXN-88412',
         'Unallocated wedding reception advance pending draft invoice issuance.', $5
       )
       ON CONFLICT (id) DO NOTHING`,
      [IDS.everest, IDS.ebBranchMain, IDS.ebFy2083, IDS.ebCustAnisha, IDS.ebCashier],
    );

    // 7. Phase 2C: Sample Purchases, Vendor Payments & Daybook Closing (both tenants)
    const ebPur1 = 'e1000000-0000-4000-8000-000000000001';
    const ebPur1Exists = await client.query('SELECT 1 FROM purchases WHERE id = $1', [ebPur1]);
    if (ebPur1Exists.rowCount === 0) {
      await client.query(
        `INSERT INTO purchases (
           id, tenant_id, branch_id, fiscal_year_id, vendor_id, supplier_invoice_no,
           purchase_date_bs, purchase_date_ad, due_date_ad,
           subtotal_paisa, taxable_paisa, exempt_paisa, vat_paisa, total_paisa, notes, recorded_by
         ) VALUES (
           $1, $2, $3, $4, 'd1000000-0000-4000-8000-000000000001', 'KFM-2083-412',
           '2083-09-07', '2026-12-22', '2027-01-06',
           8500000, 6000000, 2500000, 780000, 9280000, 'Bulk dry groceries & fresh produce for weekend weddings.', $5
         )`,
        [ebPur1, IDS.everest, IDS.ebBranchMain, IDS.ebFy2083, IDS.ebCashier],
      );
      await client.query(
        `INSERT INTO purchase_items (
           tenant_id, purchase_id, sort_order, description, unit, quantity_milli, rate_paisa,
           tax_class, line_subtotal_paisa, line_vat_paisa, line_total_paisa
         ) VALUES
           ($1, $2, 1, 'Basmati rice & packaged catering staples', 'Kg', 400000, 15000, 'TAXABLE_13', 6000000, 780000, 6780000),
           ($1, $2, 2, 'Fresh vegetables & herbs', 'Kg', 250000, 10000, 'EXEMPT', 2500000, 0, 2500000)`,
        [IDS.everest, ebPur1],
      );
      await client.query(
        `INSERT INTO vendor_payments (
           id, tenant_id, branch_id, fiscal_year_id, vendor_id, purchase_id, voucher_number,
           amount_paisa, method, payment_date_bs, payment_date_ad, reference_no, notes, recorded_by
         ) VALUES (
           'e2000000-0000-4000-8000-000000000001', $1, $2, $3, 'd1000000-0000-4000-8000-000000000001', $4,
           'VPV-2083/84-0001', 4500000, 'BANK_TRANSFER', '2083-09-09', '2026-12-24', 'PRB-88210',
           'Partial settlement against KFM-2083-412.', $5
         ) ON CONFLICT (id) DO NOTHING`,
        [IDS.everest, IDS.ebBranchMain, IDS.ebFy2083, ebPur1, IDS.ebCashier],
      );
    }

    const haPur1 = 'e6000000-0000-4000-8000-000000000001';
    const haPur1Exists = await client.query('SELECT 1 FROM purchases WHERE id = $1', [haPur1]);
    if (haPur1Exists.rowCount === 0) {
      await client.query(
        `INSERT INTO purchases (
           id, tenant_id, branch_id, fiscal_year_id, vendor_id, supplier_invoice_no,
           purchase_date_bs, purchase_date_ad, due_date_ad,
           subtotal_paisa, taxable_paisa, exempt_paisa, vat_paisa, total_paisa, notes, recorded_by
         ) VALUES (
           $1, $2, $3, $4, 'd2000000-0000-4000-8000-000000000002', 'WL-2083-9901',
           '2083-09-01', '2026-12-16', '2027-01-15',
           1800000, 1800000, 0, 234000, 2034000, 'Monthly dedicated fiber lease.', $5
         )`,
        [haPur1, IDS.himalaya, IDS.haBranchMain, IDS.haFy2083, IDS.haOwner],
      );
      await client.query(
        `INSERT INTO purchase_items (
           tenant_id, purchase_id, sort_order, description, unit, quantity_milli, rate_paisa,
           tax_class, line_subtotal_paisa, line_vat_paisa, line_total_paisa
         ) VALUES
           ($1, $2, 1, 'Enterprise leased line internet (100 Mbps)', 'Month', 1000, 1800000, 'TAXABLE_13', 1800000, 234000, 2034000)`,
        [IDS.himalaya, haPur1],
      );
    }

    // One prior approved daybook closing on Everest Banquets (establishes opening cash = NPR 25,000.00 for today!)
    await client.query(
      `INSERT INTO daybook_sessions (
         id, tenant_id, branch_id, register_code, business_date_bs, business_date_ad,
         opening_cash_paisa, cash_sales_paisa, cash_advances_paisa, other_cash_in_paisa,
         cash_expenses_paisa, cash_refunds_paisa, vendor_cash_paisa,
         expected_closing_paisa, actual_closing_paisa, variance_paisa,
         status, closed_by, approved_by, closed_at, approved_at, notes
       ) VALUES (
         'e8000000-0000-4000-8000-000000000001', $1, $2, 'MAIN', '2083-09-10', '2026-12-25',
         1500000, 1200000, 0, 0, 200000, 0, 0,
         2500000, 2500000, 0,
         'APPROVED', $3, $3, '2026-12-25T14:30:00Z', '2026-12-25T15:00:00Z',
         'Prior day balanced drawer carried forward.'
       ) ON CONFLICT (id) DO NOTHING`,
      [IDS.everest, IDS.ebBranchMain, IDS.ebCashier],
    );

    await client.query('COMMIT');
    console.log('[seed:phase2] Successfully seeded Phase 2A/2B/2C demo records.');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    await client.end();
  }
}

seedPhase2().catch((err) => {
  console.error('[seed:phase2] Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
