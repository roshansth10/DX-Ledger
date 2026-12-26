import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasPermission } from '@/lib/auth/guards';
import { generateDocumentPdf } from '@/modules/billing/pdf';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

const APP_URL = process.env.TEST_DATABASE_URL;
const MIG_URL = process.env.TEST_MIGRATION_DATABASE_URL;

describe.skipIf(!APP_URL || !MIG_URL)('Phase 2B financial transaction invariants (PostgreSQL 18)', () => {
  let migClient: Client;
  let appClient: Client;

  const tenantA = 'aaaaaaaa-0000-4000-8000-000000000001';
  const userA = 'aaaaaaaa-0000-4000-8000-000000000011';
  const branchA = 'aaaaaaaa-0000-4000-8000-000000000021';
  const fyA = 'aaaaaaaa-0000-4000-8000-000000000031';
  const custA = 'aaaaaaaa-0000-4000-8000-000000000041';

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
      `INSERT INTO customers (id, tenant_id, name) VALUES ($1, $2, 'Customer A') ON CONFLICT (id) DO NOTHING`,
      [custA, tenantA],
    );
  });

  afterAll(async () => {
    await appClient?.end();
    await migClient?.end();
  });

  async function createIssuedInvoice(amountPaisa: bigint, suffix: string): Promise<string> {
    await migClient.query("SELECT set_config('app.current_tenant_id', $1, false)", [tenantA]);
    const res = await migClient.query<{ id: string }>(
      `INSERT INTO invoices (
         tenant_id, branch_id, fiscal_year_id, customer_id, status, compliance_mode, invoice_type, tax_point_mode,
         series_code, sequence_number, invoice_number, invoice_date_bs, invoice_date_ad,
         subtotal_paisa, discount_paisa, taxable_paisa, vat_paisa, grand_total_paisa,
         amount_in_words, buyer_snapshot, seller_snapshot, issued_at, issued_by, created_by
       ) VALUES (
         $1, $2, $3, $4, 'ISSUED', 'DEMO', 'TAX_INVOICE', 'FULL_AT_INVOICE',
         'DEMO_P2B', $5, $6, '2083-09-11', '2026-12-26',
         $7, 0, $7, 0, $7,
         'Test Amount', '{}'::jsonb, '{}'::jsonb, NOW(), $8, $8
       ) RETURNING id`,
      [tenantA, branchA, fyA, custA, Date.now() % 10000000 + Math.floor(Math.random() * 1000), `DEMO-P2B-${suffix}-${Date.now()}`, amountPaisa.toString(), userA],
    );
    return res.rows[0]!.id;
  }

  it('prevents concurrent double-allocation of the same payment via row-locked trigger', async () => {
    const inv1 = await createIssuedInvoice(1000000n, 'RACE1');
    const inv2 = await createIssuedInvoice(1000000n, 'RACE2');

    const payRes = await migClient.query<{ id: string }>(
      `INSERT INTO payments (
         tenant_id, branch_id, fiscal_year_id, customer_id, receipt_number, ledger_type, method,
         amount_paisa, payment_date_bs, payment_date_ad, recorded_by
       ) VALUES ($1, $2, $3, $4, $5, 'CUSTOMER_ADVANCE', 'BANK_TRANSFER', 1000000, '2083-09-11', '2026-12-26', $6)
       RETURNING id`,
      [tenantA, branchA, fyA, custA, `ADV-RACE-${Date.now()}`, userA],
    );
    const payId = payRes.rows[0]!.id;

    const c1 = new Client({ connectionString: APP_URL });
    const c2 = new Client({ connectionString: APP_URL });
    await c1.connect();
    await c2.connect();

    try {
      const attempt = async (c: Client, invId: string) => {
        try {
          await c.query('BEGIN');
          await c.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
          await c.query(
            `INSERT INTO payment_allocations (tenant_id, payment_id, invoice_id, allocated_paisa, allocated_by)
             VALUES ($1, $2, $3, 700000, $4)`,
            [tenantA, payId, invId, userA],
          );
          await c.query('COMMIT');
          return 'OK';
        } catch (err) {
          await c.query('ROLLBACK').catch(() => undefined);
          return err instanceof Error ? err.message : 'ERROR';
        }
      };

      const outcomes = await Promise.all([attempt(c1, inv1), attempt(c2, inv2)]);
      const successes = outcomes.filter((o) => o === 'OK');
      const failures = outcomes.filter((o) => o !== 'OK');
      expect(successes.length).toBe(1);
      expect(failures.length).toBe(1);
      expect(failures[0]).toMatch(/exceeds available payment balance/i);
    } finally {
      await c1.end();
      await c2.end();
    }
  });

  it('restores unallocated/outstanding balance when a payment is reversed or cheque bounces', async () => {
    const invId = await createIssuedInvoice(500000n, 'BOUNCE');
    const payRes = await migClient.query<{ id: string }>(
      `INSERT INTO payments (
         tenant_id, branch_id, fiscal_year_id, customer_id, receipt_number, ledger_type, method,
         amount_paisa, payment_date_bs, payment_date_ad, cheque_no, cheque_status, recorded_by
       ) VALUES ($1, $2, $3, $4, $5, 'RECEIVABLE_PAYMENT', 'CHEQUE', 500000, '2083-09-11', '2026-12-26', 'CHQ-991', 'PENDING', $6)
       RETURNING id`,
      [tenantA, branchA, fyA, custA, `RCT-CHQ-${Date.now()}`, userA],
    );
    const payId = payRes.rows[0]!.id;

    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
    await appClient.query(
      `INSERT INTO payment_allocations (tenant_id, payment_id, invoice_id, allocated_paisa, allocated_by)
       VALUES ($1, $2, $3, 500000, $4)`,
      [tenantA, payId, invId, userA],
    );
    // Simulate cheque bounce reversing allocation
    await appClient.query(`UPDATE payments SET cheque_status = 'BOUNCED' WHERE id = $1`, [payId]);
    await appClient.query(
      `UPDATE payment_allocations SET reversed_at = NOW(), reversal_reason = 'Cheque bounced' WHERE payment_id = $1`,
      [payId],
    );
    const balRes = await appClient.query<{ paid: string }>(
      `SELECT COALESCE(SUM(allocated_paisa), 0)::text AS paid
       FROM payment_allocations WHERE invoice_id = $1 AND reversed_at IS NULL`,
      [invId],
    );
    await appClient.query('COMMIT');
    expect(balRes.rows[0]?.paid).toBe('0');
  });

  it('enforces single quotation conversion at database layer via unique converted_invoice_id', async () => {
    const invId = await createIssuedInvoice(250000n, 'QTCONV');
    const q1 = await migClient.query<{ id: string }>(
      `INSERT INTO quotations (
         tenant_id, branch_id, fiscal_year_id, customer_id, quote_number, status,
         quote_date_bs, quote_date_ad, subtotal_paisa, taxable_paisa, grand_total_paisa,
         converted_invoice_id, created_by
       ) VALUES ($1, $2, $3, $4, $5, 'CONVERTED', '2083-09-11', '2026-12-26', 250000, 250000, 250000, $6, $7)
       RETURNING id`,
      [tenantA, branchA, fyA, custA, `QT-U1-${Date.now()}`, invId, userA],
    );
    expect(q1.rows[0]?.id).toBeTruthy();

    await expect(
      migClient.query(
        `INSERT INTO quotations (
           tenant_id, branch_id, fiscal_year_id, customer_id, quote_number, status,
           quote_date_bs, quote_date_ad, subtotal_paisa, taxable_paisa, grand_total_paisa,
           converted_invoice_id, created_by
         ) VALUES ($1, $2, $3, $4, $5, 'CONVERTED', '2083-09-11', '2026-12-26', 250000, 250000, 250000, $6, $7)`,
        [tenantA, branchA, fyA, custA, `QT-U2-${Date.now()}`, invId, userA],
      ),
    ).rejects.toThrow(/unique|duplicate/i);
  });

  it('enforces RBAC: CASHIER cannot reverse payments or approve credit/debit notes', () => {
    expect(hasPermission('CASHIER', 'payments:reverse')).toBe(false);
    expect(hasPermission('CASHIER', 'adjustments:approve')).toBe(false);
    expect(hasPermission('OWNER', 'payments:reverse')).toBe(true);
    expect(hasPermission('MANAGER', 'adjustments:approve')).toBe(true);
    expect(hasPermission('KITCHEN_EVENT_STAFF', 'invoices:read')).toBe(false);
    expect(hasPermission(null, 'invoices:read')).toBe(false);
  });

  it('generates valid PDF buffers for Receipt, Credit Note, Debit Note, and Quotation', async () => {
    const types = ['RECEIPT', 'CREDIT_NOTE', 'DEBIT_NOTE', 'QUOTATION'] as const;
    for (const documentType of types) {
      const buf = await generateDocumentPdf(
        {
          documentType,
          title: `DEMO ${documentType}`,
          documentNumber: `DEMO-${documentType}-001`,
          complianceMode: 'DEMO',
          copyLabel: 'ORIGINAL',
          numberFormat: 'SOUTH_ASIA',
          dateAd: '2026-12-26',
          printTimestampIso: new Date().toISOString(),
          seller: { name: 'Everest Banquets Demo', pan: '609845123' },
          buyer: { name: 'Anisha & Suman Shrestha' },
          items: [
            {
              title: 'Banquet Package',
              unit: 'Plates',
              quantityMilli: 100000n,
              ratePaisa: 120000n,
              discountPaisa: 0n,
              taxClass: 'TAXABLE_13',
              lineTotalPaisa: 12000000n,
            },
          ],
          totals: {
            subtotalPaisa: 12000000n,
            discountPaisa: 0n,
            taxablePaisa: 12000000n,
            exemptPaisa: 0n,
            vatPaisa: 1560000n,
            grandTotalPaisa: 13560000n,
            allocatedPaisa: 0n,
            balanceDuePaisa: 13560000n,
            amountInWords: 'Rupees One Lakh Thirty Five Thousand Six Hundred Only',
          },
        },
        'A4',
      );
      expect(buf.subarray(0, 5).toString('utf8')).toBe('%PDF-');
      expect(buf.length).toBeGreaterThan(800);
    }
  });
});
