import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

const APP_URL = process.env.TEST_DATABASE_URL;
const MIG_URL = process.env.TEST_MIGRATION_DATABASE_URL;

describe.skipIf(!APP_URL || !MIG_URL)('Phase 2C vendors, purchases & daybook invariants (PostgreSQL 18)', () => {
  let migClient: Client;
  let appClient: Client;

  const tenantA = 'aaaaaaaa-0000-4000-8000-000000000001';
  const userA = 'aaaaaaaa-0000-4000-8000-000000000011';
  const branchA = 'aaaaaaaa-0000-4000-8000-000000000021';
  const fyA = 'aaaaaaaa-0000-4000-8000-000000000031';
  const vendorA = 'aaaaaaaa-0000-4000-8000-000000000061';

  beforeAll(async () => {
    migClient = new Client({ connectionString: MIG_URL });
    appClient = new Client({ connectionString: APP_URL });
    await migClient.connect();
    await appClient.connect();

    await migClient.query(
      `INSERT INTO users (id, email, full_name, password_hash)
       VALUES ($1, 'int-test-a@dx.local', 'Int User A', '$argon2id$placeholder')
       ON CONFLICT (id) DO NOTHING`,
      [userA],
    );
    await migClient.query(
      `INSERT INTO tenants (id, slug, legal_name, display_name)
       VALUES ($1, 'int-tenant-a', 'Tenant A', 'Tenant A')
       ON CONFLICT (id) DO NOTHING`,
      [tenantA],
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
      `INSERT INTO vendors (id, tenant_id, name) VALUES ($1, $2, 'Test Supplier') ON CONFLICT (id) DO NOTHING`,
      [vendorA, tenantA],
    );
  });

  afterAll(async () => {
    await appClient?.end();
    await migClient?.end();
  });

  it('prevents duplicate closing of the same daybook register and business date', async () => {
    const testDate = '2026-12-20';
    await migClient.query(`DELETE FROM daybook_sessions WHERE tenant_id = $1 AND business_date_ad = $2`, [
      tenantA,
      testDate,
    ]);

    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
    await appClient.query(
      `INSERT INTO daybook_sessions (
         tenant_id, branch_id, register_code, business_date_bs, business_date_ad,
         opening_cash_paisa, expected_closing_paisa, actual_closing_paisa, variance_paisa, status, closed_by, closed_at
       ) VALUES ($1, $2, 'MAIN', '2083-09-05', $3, 100000, 150000, 149500, -500, 'CLOSED', $4, NOW())`,
      [tenantA, branchA, testDate, userA],
    );
    await appClient.query('COMMIT');

    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
    await expect(
      appClient.query(
        `INSERT INTO daybook_sessions (
           tenant_id, branch_id, register_code, business_date_bs, business_date_ad,
           opening_cash_paisa, expected_closing_paisa, actual_closing_paisa, variance_paisa, status, closed_by, closed_at
         ) VALUES ($1, $2, 'MAIN', '2083-09-05', $3, 100000, 150000, 150000, 0, 'CLOSED', $4, NOW())`,
        [tenantA, branchA, testDate, userA],
      ),
    ).rejects.toThrow(/unique|duplicate/i);
    await appClient.query('ROLLBACK');
  });

  it('calculates expected closing cash and variance deterministically', () => {
    const opening = 2500000n;
    const cashSales = 1200000n;
    const cashAdvances = 500000n;
    const cashDeposits = 200000n;
    const cashExpenses = 350000n;
    const cashRefunds = 100000n;
    const vendorCash = 150000n;

    const expected = opening + cashSales + cashAdvances + cashDeposits - cashExpenses - cashRefunds - vendorCash;
    const actualCounted = 3780000n;
    const variance = actualCounted - expected;

    expect(expected).toBe(3800000n);
    expect(variance).toBe(-20000n);
  });

  it('prevents duplicate supplier invoice numbers per tenant & vendor', async () => {
    const billNo = `SUP-DUP-${Date.now()}`;
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
    await appClient.query(
      `INSERT INTO purchases (
         tenant_id, branch_id, fiscal_year_id, vendor_id, supplier_invoice_no,
         purchase_date_bs, purchase_date_ad, subtotal_paisa, taxable_paisa, vat_paisa, total_paisa, recorded_by
       ) VALUES ($1, $2, $3, $4, $5, '2083-09-11', '2026-12-26', 100000, 100000, 13000, 113000, $6)`,
      [tenantA, branchA, fyA, vendorA, billNo, userA],
    );
    await appClient.query('COMMIT');

    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
    await expect(
      appClient.query(
        `INSERT INTO purchases (
           tenant_id, branch_id, fiscal_year_id, vendor_id, supplier_invoice_no,
           purchase_date_bs, purchase_date_ad, subtotal_paisa, taxable_paisa, vat_paisa, total_paisa, recorded_by
         ) VALUES ($1, $2, $3, $4, $5, '2083-09-11', '2026-12-26', 100000, 100000, 13000, 113000, $6)`,
        [tenantA, branchA, fyA, vendorA, billNo, userA],
      ),
    ).rejects.toThrow(/unique|duplicate/i);
    await appClient.query('ROLLBACK');
  });
});
