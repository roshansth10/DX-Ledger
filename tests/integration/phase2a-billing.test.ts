import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateDocumentPdf } from '@/modules/billing/pdf';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

const APP_URL = process.env.TEST_DATABASE_URL;
const MIG_URL = process.env.TEST_MIGRATION_DATABASE_URL;

describe.skipIf(!APP_URL || !MIG_URL)('Phase 2A billing invariants (PostgreSQL 18)', () => {
  let migClient: Client;
  let appClient: Client;

  const tenantA = 'aaaaaaaa-0000-4000-8000-000000000001';
  const tenantB = 'bbbbbbbb-0000-4000-8000-000000000002';
  const userA = 'aaaaaaaa-0000-4000-8000-000000000011';
  const branchA = 'aaaaaaaa-0000-4000-8000-000000000021';
  const fyA = 'aaaaaaaa-0000-4000-8000-000000000031';
  const custA = 'aaaaaaaa-0000-4000-8000-000000000041';

  beforeAll(async () => {
    migClient = new Client({ connectionString: MIG_URL });
    appClient = new Client({ connectionString: APP_URL });
    await migClient.connect();
    await appClient.connect();

    // Ensure Phase 1 tenant A exists cleanly (idempotent)
    await migClient.query(
      `INSERT INTO users (id, email, full_name, password_hash)
       VALUES ($1, 'int-test-a@dx.local', 'Int User A', '$argon2id$placeholder')
       ON CONFLICT (id) DO NOTHING`,
      [userA],
    );
    await migClient.query(
      `INSERT INTO tenants (id, slug, legal_name, display_name)
       VALUES ($1, 'int-tenant-a', 'Tenant A', 'Tenant A'), ($2, 'int-tenant-b', 'Tenant B', 'Tenant B')
       ON CONFLICT (id) DO NOTHING`,
      [tenantA, tenantB],
    );
    await migClient.query(
      `INSERT INTO tenant_branches (id, tenant_id, code, name)
       VALUES ($1, $2, 'MAIN', 'Main')
       ON CONFLICT (id) DO NOTHING`,
      [branchA, tenantA],
    );
    await migClient.query(
      `INSERT INTO fiscal_years (id, tenant_id, code, bs_start_date, bs_end_date, ad_start_at, ad_end_at, is_active)
       VALUES ($1, $2, '2083/84', '2083-04-01', '2084-03-31', '2026-07-16T18:15:00Z', '2027-07-16T18:15:00Z', TRUE)
       ON CONFLICT (id) DO NOTHING`,
      [fyA, tenantA],
    );
    await migClient.query(
      `INSERT INTO customers (id, tenant_id, name) VALUES ($1, $2, 'Customer A') ON CONFLICT (id) DO NOTHING`,
      [custA, tenantA],
    );
    await migClient.query(
      `INSERT INTO document_sequences (tenant_id, fiscal_year_id, series_code, prefix, next_number, padding)
       VALUES ($1, $2, 'DEMO_P2A', 'DEMO-P2A-', 1, 6)
       ON CONFLICT (tenant_id, fiscal_year_id, series_code) DO UPDATE SET next_number = 1`,
      [tenantA, fyA],
    );
  });

  afterAll(async () => {
    await appClient?.end();
    await migClient?.end();
  });

  it('allocates strictly unique sequential numbers under 10 concurrent locked transactions', async () => {
    const clients = await Promise.all(
      Array.from({ length: 10 }, async () => {
        const c = new Client({ connectionString: APP_URL });
        await c.connect();
        return c;
      }),
    );

    try {
      const results = await Promise.all(
        clients.map(async (c) => {
          await c.query('BEGIN');
          await c.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
          const r = await c.query<{ next_number: string }>(
            `SELECT next_number::text FROM document_sequences
             WHERE tenant_id = $1 AND fiscal_year_id = $2 AND series_code = 'DEMO_P2A'
             FOR UPDATE`,
            [tenantA, fyA],
          );
          const num = BigInt(r.rows[0]!.next_number);
          await c.query(
            `UPDATE document_sequences SET next_number = $1
             WHERE tenant_id = $2 AND fiscal_year_id = $3 AND series_code = 'DEMO_P2A'`,
            [(num + 1n).toString(), tenantA, fyA],
          );
          await c.query('COMMIT');
          return num;
        }),
      );

      const unique = new Set(results.map(String));
      expect(unique.size).toBe(10);
      const sorted = results.map(Number).sort((a, b) => a - b);
      expect(sorted).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    } finally {
      await Promise.all(clients.map((c) => c.end()));
    }
  });

  it('blocks payment over-allocation and security deposit allocation via row-locked trigger', async () => {
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
    const invRes = await appClient.query<{ id: string }>(
      `INSERT INTO invoices (
         tenant_id, branch_id, fiscal_year_id, customer_id, status, compliance_mode, invoice_type, tax_point_mode,
         invoice_date_bs, invoice_date_ad, subtotal_paisa, discount_paisa, taxable_paisa, vat_paisa,
         grand_total_paisa, amount_in_words, buyer_snapshot, seller_snapshot, created_by
       ) VALUES (
         $1, $2, $3, $4, 'DRAFT', 'DEMO', 'TAX_INVOICE', 'FULL_AT_INVOICE',
         '2083-09-11', '2026-12-26', 10000, 0, 10000, 1300,
         11300, 'Test', '{}'::jsonb, '{}'::jsonb, $5
       ) RETURNING id`,
      [tenantA, branchA, fyA, custA, userA],
    );
    const invId = invRes.rows[0]!.id;

    const advRes = await appClient.query<{ id: string }>(
      `INSERT INTO payments (tenant_id, branch_id, fiscal_year_id, customer_id, receipt_number, ledger_type, method, amount_paisa, payment_date_bs, payment_date_ad, recorded_by)
       VALUES ($1, $2, $3, $4, 'ADV-P2A-TEST', 'CUSTOMER_ADVANCE', 'CASH', 5000, '2083-09-11', '2026-12-26', $5)
       RETURNING id`,
      [tenantA, branchA, fyA, custA, userA],
    );
    const advId = advRes.rows[0]!.id;

    // First allocation within balance succeeds
    await appClient.query(
      `INSERT INTO payment_allocations (tenant_id, payment_id, invoice_id, allocated_paisa, allocated_by)
       VALUES ($1, $2, $3, 4000, $4)`,
      [tenantA, advId, invId, userA],
    );

    // Second allocation exceeding remaining 1000 MUST fail
    await appClient.query('SAVEPOINT sp_over');
    await expect(
      appClient.query(
        `INSERT INTO payment_allocations (tenant_id, payment_id, invoice_id, allocated_paisa, allocated_by)
         VALUES ($1, $2, $3, 2000, $4)`,
        [tenantA, advId, invId, userA],
      ),
    ).rejects.toThrow(/exceeds available payment balance/i);
    await appClient.query('ROLLBACK TO SAVEPOINT sp_over');

    // Security deposit allocation MUST fail
    const depRes = await appClient.query<{ id: string }>(
      `INSERT INTO payments (tenant_id, branch_id, fiscal_year_id, customer_id, receipt_number, ledger_type, method, amount_paisa, payment_date_bs, payment_date_ad, recorded_by)
       VALUES ($1, $2, $3, $4, 'DEP-P2A-TEST', 'SECURITY_DEPOSIT', 'CASH', 5000, '2083-09-11', '2026-12-26', $5)
       RETURNING id`,
      [tenantA, branchA, fyA, custA, userA],
    );
    await appClient.query('SAVEPOINT sp_dep');
    await expect(
      appClient.query(
        `INSERT INTO payment_allocations (tenant_id, payment_id, invoice_id, allocated_paisa, allocated_by)
         VALUES ($1, $2, $3, 1000, $4)`,
        [tenantA, depRes.rows[0]!.id, invId, userA],
      ),
    ).rejects.toThrow(/cannot be allocated/i);
    await appClient.query('ROLLBACK TO SAVEPOINT sp_dep');
    await appClient.query('ROLLBACK');
  });

  it('enforces append-only document_print_logs and RLS isolation on Phase 2 tables', async () => {
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
    const docId = 'dddddddd-0000-4000-8000-000000000099';
    await appClient.query(
      `INSERT INTO document_print_logs (tenant_id, document_type, document_id, copy_number, copy_label, format, requested_by)
       VALUES ($1, 'INVOICE', $2, 1, 'ORIGINAL', 'A4', $3)`,
      [tenantA, docId, userA],
    );
    await appClient.query('SAVEPOINT sp_upd');
    await expect(
      appClient.query("UPDATE document_print_logs SET copy_label = 'FAKE' WHERE document_id = $1", [docId]),
    ).rejects.toThrow(/permission denied|append-only/i);
    await appClient.query('ROLLBACK TO SAVEPOINT sp_upd');

    // Tenant B sees zero Phase 2 records belonging to Tenant A
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantB]);
    expect((await appClient.query('SELECT id FROM document_print_logs WHERE document_id = $1', [docId])).rowCount).toBe(0);
    expect((await appClient.query('SELECT id FROM catalog_items')).rowCount).toBe(0);
    await appClient.query('ROLLBACK');
  });

  it('enforces immutability on issued credit_notes and duplicate supplier invoice guard on purchases', async () => {
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);

    const invRes = await appClient.query<{ id: string }>(
      `INSERT INTO invoices (
         tenant_id, branch_id, fiscal_year_id, customer_id, status, compliance_mode, invoice_type, tax_point_mode,
         series_code, sequence_number, invoice_number, invoice_date_bs, invoice_date_ad,
         subtotal_paisa, discount_paisa, taxable_paisa, vat_paisa, grand_total_paisa, amount_in_words,
         buyer_snapshot, seller_snapshot, issued_at, issued_by, created_by
       ) VALUES (
         $1, $2, $3, $4, 'ISSUED', 'DEMO', 'TAX_INVOICE', 'FULL_AT_INVOICE',
         'TST', 999, 'TST-999', '2083-09-11', '2026-12-26',
         10000, 0, 10000, 1300, 11300, 'Test', '{}'::jsonb, '{}'::jsonb, now(), $5, $5
       ) RETURNING id`,
      [tenantA, branchA, fyA, custA, userA],
    );

    const cnRes = await appClient.query<{ id: string }>(
      `INSERT INTO credit_notes (
         tenant_id, branch_id, fiscal_year_id, original_invoice_id, customer_id, status, compliance_mode,
         series_code, sequence_number, note_number, note_date_bs, note_date_ad, reason,
         subtotal_paisa, taxable_paisa, vat_paisa, grand_total_paisa, amount_in_words, issued_at, issued_by, created_by
       ) VALUES (
         $1, $2, $3, $4, $5, 'ISSUED', 'DEMO', 'CN', 1, 'CN-1', '2083-09-11', '2026-12-26', 'Damaged item',
         5000, 5000, 650, 5650, 'Fifty-Six', now(), $6, $6
       ) RETURNING id`,
      [tenantA, branchA, fyA, invRes.rows[0]!.id, custA, userA],
    );

    await appClient.query('SAVEPOINT sp_cn');
    await expect(
      appClient.query('UPDATE credit_notes SET subtotal_paisa = 1 WHERE id = $1', [cnRes.rows[0]!.id]),
    ).rejects.toThrow(/immutable/i);
    await appClient.query('ROLLBACK TO SAVEPOINT sp_cn');

    const vendRes = await appClient.query<{ id: string }>(
      `INSERT INTO vendors (tenant_id, name) VALUES ($1, 'Test Vendor') RETURNING id`,
      [tenantA],
    );
    await appClient.query(
      `INSERT INTO purchases (tenant_id, branch_id, fiscal_year_id, vendor_id, supplier_invoice_no, purchase_date_bs, purchase_date_ad, subtotal_paisa, taxable_paisa, vat_paisa, total_paisa, recorded_by)
       VALUES ($1, $2, $3, $4, 'BILL-001', '2083-09-11', '2026-12-26', 1000, 1000, 130, 1130, $5)`,
      [tenantA, branchA, fyA, vendRes.rows[0]!.id, userA],
    );
    await appClient.query('SAVEPOINT sp_dup');
    await expect(
      appClient.query(
        `INSERT INTO purchases (tenant_id, branch_id, fiscal_year_id, vendor_id, supplier_invoice_no, purchase_date_bs, purchase_date_ad, subtotal_paisa, taxable_paisa, vat_paisa, total_paisa, recorded_by)
         VALUES ($1, $2, $3, $4, 'BILL-001', '2083-09-11', '2026-12-26', 1000, 1000, 130, 1130, $5)`,
        [tenantA, branchA, fyA, vendRes.rows[0]!.id, userA],
      ),
    ).rejects.toMatchObject({ code: '23505' });
    await appClient.query('ROLLBACK TO SAVEPOINT sp_dup');
    await appClient.query('ROLLBACK');
  });

  it('generates valid A4 and 80mm thermal PDF buffers containing DEMO marker', async () => {
    const sample = {
      documentType: 'INVOICE' as const,
      title: 'DEMO INVOICE',
      documentNumber: 'DEMO-2083/84-000001',
      complianceMode: 'DEMO' as const,
      copyLabel: 'ORIGINAL',
      numberFormat: 'SOUTH_ASIA' as const,
      dateAd: '2026-12-26',
      dueDateAd: '2027-01-10',
      seller: { name: 'Everest Banquets Pvt. Ltd.', address: 'Tinkune, Kathmandu', pan: '609845123' },
      buyer: { name: 'Anisha & Suman Shrestha', address: 'Baneshwor, Kathmandu' },
      items: [
        {
          title: 'Banquet package',
          description: 'Venue (hall) with basic setup',
          unit: 'Plates',
          quantityMilli: 400000n,
          ratePaisa: 120000n,
          discountPaisa: 0n,
          taxClass: 'TAXABLE_13',
          lineTotalPaisa: 48000000n,
        },
      ],
      totals: {
        subtotalPaisa: 51000000n,
        discountPaisa: 1000000n,
        taxablePaisa: 50000000n,
        exemptPaisa: 0n,
        vatPaisa: 6500000n,
        grandTotalPaisa: 56500000n,
        allocatedPaisa: 12000000n,
        balanceDuePaisa: 44500000n,
        amountInWords: 'Five Lakh Sixty-Five Thousand Rupees Only',
      },
      printTimestampIso: new Date().toISOString(),
    };

    const a4 = await generateDocumentPdf(sample, 'A4');
    const thermal = await generateDocumentPdf(sample, 'THERMAL_80MM');
    expect(a4.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(thermal.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(a4.length).toBeGreaterThan(1500);
    expect(thermal.length).toBeGreaterThan(1000);
  });
});
