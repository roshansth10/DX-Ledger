import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '@/lib/auth/password';
import { hasPermission } from '@/lib/auth/guards';
import { generateOpaqueToken, sha256Hex } from '@/lib/crypto';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

const APP_URL = process.env.TEST_DATABASE_URL;
const MIG_URL = process.env.TEST_MIGRATION_DATABASE_URL;

/**
 * Integration tests run against real local PostgreSQL 18 (dx_ledger_test)
 * verifying RLS isolation, immutability triggers, append-only audit logs,
 * GiST booking-overlap protection, auth sessions, RBAC, and module flags.
 */
describe.skipIf(!APP_URL || !MIG_URL)('PostgreSQL foundation invariants', () => {
  let migClient: Client;
  let appClient: Client;

  const tenantA = 'aaaaaaaa-0000-4000-8000-000000000001';
  const tenantB = 'bbbbbbbb-0000-4000-8000-000000000002';
  const userA = 'aaaaaaaa-0000-4000-8000-000000000011';
  const branchA = 'aaaaaaaa-0000-4000-8000-000000000021';
  const fyA = 'aaaaaaaa-0000-4000-8000-000000000031';
  const custA = 'aaaaaaaa-0000-4000-8000-000000000041';
  const hallA = 'aaaaaaaa-0000-4000-8000-000000000051';
  const invA = 'aaaaaaaa-0000-4000-8000-000000000061';
  const payA = 'aaaaaaaa-0000-4000-8000-000000000071';
  const expA = 'aaaaaaaa-0000-4000-8000-000000000081';

  beforeAll(async () => {
    migClient = new Client({ connectionString: MIG_URL });
    appClient = new Client({ connectionString: APP_URL });
    await migClient.connect();
    await appClient.connect();

    // Seed isolated fixture data using migrator owner inside RLS-aware transaction
    await migClient.query('BEGIN');
    try {
      const pwHash = await hashPassword('TestPass!2026');
      await migClient.query(
        `INSERT INTO users (id, email, full_name, password_hash)
         VALUES ($1, 'int-test-a@dx.local', 'Int User A', $2)
         ON CONFLICT (id) DO UPDATE SET password_hash = EXCLUDED.password_hash`,
        [userA, pwHash],
      );
      await migClient.query(
        `INSERT INTO tenants (id, slug, legal_name, display_name)
         VALUES ($1, 'int-tenant-a', 'Tenant A', 'Tenant A'), ($2, 'int-tenant-b', 'Tenant B', 'Tenant B')
         ON CONFLICT (id) DO NOTHING`,
        [tenantA, tenantB],
      );

      // Platform admin context for branches & module flags
      await migClient.query("SELECT set_config('app.is_platform_admin', 'true', true)");
      await migClient.query("SELECT set_config('app.current_tenant_id', '', true)");
      await migClient.query(
        `INSERT INTO tenant_branches (id, tenant_id, code, name) VALUES ($1, $2, 'MAIN', 'Main') ON CONFLICT (id) DO NOTHING`,
        [branchA, tenantA],
      );
      await migClient.query(
        `INSERT INTO tenant_modules (tenant_id, module_key, is_enabled)
         VALUES ($1, 'core_billing', TRUE), ($1, 'venue_banquet', TRUE), ($2, 'core_billing', TRUE), ($2, 'venue_banquet', FALSE)
         ON CONFLICT (tenant_id, module_key) DO UPDATE SET is_enabled = EXCLUDED.is_enabled`,
        [tenantA, tenantB],
      );

      // Tenant A RLS context for financial & venue fixture rows
      await migClient.query("SELECT set_config('app.is_platform_admin', 'false', true)");
      await migClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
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
        `INSERT INTO venue_halls (id, tenant_id, branch_id, code, name, min_capacity, max_capacity)
         VALUES ($1, $2, $3, 'H1', 'Hall One', 50, 300) ON CONFLICT (id) DO NOTHING`,
        [hallA, tenantA, branchA],
      );
      await migClient.query(
        `INSERT INTO invoices (
           id, tenant_id, branch_id, fiscal_year_id, customer_id, status, compliance_mode, invoice_type, tax_point_mode,
           series_code, sequence_number, invoice_number, invoice_date_bs, invoice_date_ad,
           subtotal_paisa, discount_paisa, taxable_paisa, vat_paisa, grand_total_paisa, amount_in_words,
           buyer_snapshot, seller_snapshot, issued_at, issued_by, created_by
         )
         VALUES (
           $1, $2, $3, $4, $5, 'ISSUED', 'DEMO', 'TAX_INVOICE', 'FULL_AT_INVOICE',
           'DEMO', 1, 'DEMO-INT-1', '2083-09-11', '2026-12-26',
           10000, 0, 10000, 1300, 11300, 'One Hundred Thirteen Rupees Only',
           '{}'::jsonb, '{}'::jsonb, now(), $6, $6
         )
         ON CONFLICT (id) DO NOTHING`,
        [invA, tenantA, branchA, fyA, custA, userA],
      );
      await migClient.query(
        `INSERT INTO payments (id, tenant_id, branch_id, fiscal_year_id, customer_id, receipt_number, ledger_type, method, amount_paisa, payment_date_bs, payment_date_ad, recorded_by)
         VALUES ($1, $2, $3, $4, $5, 'RCT-INT-1', 'RECEIVABLE_PAYMENT', 'CASH', 5000, '2083-09-11', '2026-12-26', $6)
         ON CONFLICT (id) DO NOTHING`,
        [payA, tenantA, branchA, fyA, custA, userA],
      );
      await migClient.query(
        `INSERT INTO expenses (id, tenant_id, branch_id, fiscal_year_id, vendor_name, expense_date_bs, expense_date_ad, cost_category, subtotal_paisa, vat_paisa, total_paisa, recorded_by)
         VALUES ($1, $2, $3, $4, 'Vendor A', '2083-09-11', '2026-12-26', 'FOOD', 2500, 0, 2500, $5)
         ON CONFLICT (id) DO NOTHING`,
        [expA, tenantA, branchA, fyA, userA],
      );
      await migClient.query(
        `INSERT INTO audit_logs (tenant_id, actor_user_id, action, entity_type, entity_id, metadata)
         SELECT $1::uuid, $2::uuid, 'INT_TEST_SEED', 'tenant', $1::text, '{}'::jsonb
         WHERE NOT EXISTS (SELECT 1 FROM audit_logs WHERE tenant_id = $1::uuid AND action = 'INT_TEST_SEED')`,
        [tenantA, userA],
      );
      await migClient.query('COMMIT');
    } catch (err) {
      await migClient.query('ROLLBACK');
      throw err;
    }
  });

  afterAll(async () => {
    await appClient?.end();
    await migClient?.end();
  });

  it('enforces RLS fail-closed when unset, isolates Tenant B from Tenant A, and blocks cross-tenant inserts', async () => {
    await appClient.query('BEGIN');
    const unsetRes = await appClient.query('SELECT id FROM invoices');
    expect(unsetRes.rowCount).toBe(0);

    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantB]);
    expect((await appClient.query('SELECT id FROM invoices')).rowCount).toBe(0);
    expect((await appClient.query('SELECT id FROM customers')).rowCount).toBe(0);
    expect((await appClient.query('SELECT id FROM payments')).rowCount).toBe(0);
    expect((await appClient.query('SELECT id FROM expenses')).rowCount).toBe(0);
    expect((await appClient.query('SELECT id FROM venue_halls')).rowCount).toBe(0);

    // Cross-tenant INSERT under Tenant B context targeting Tenant A must fail with 42501
    await expect(
      appClient.query(
        `INSERT INTO customers (tenant_id, name) VALUES ($1, 'Spoofed Customer')`,
        [tenantA],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await appClient.query('ROLLBACK');

    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
    const invA = await appClient.query<{ tenant_id: string }>('SELECT tenant_id FROM invoices');
    const custA = await appClient.query<{ tenant_id: string }>('SELECT tenant_id FROM customers');
    expect(invA.rowCount).toBeGreaterThanOrEqual(1);
    expect(invA.rows.every((r) => r.tenant_id === tenantA)).toBe(true);
    expect(custA.rowCount).toBeGreaterThanOrEqual(1);
    expect(custA.rows.every((r) => r.tenant_id === tenantA)).toBe(true);
    await appClient.query('ROLLBACK');
  });

  it('prevents platform admin from bypassing RLS on financial tables', async () => {
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.is_platform_admin', 'true', true)");
    await appClient.query("SELECT set_config('app.current_tenant_id', '', true)");
    expect((await appClient.query('SELECT id FROM invoices')).rowCount).toBe(0);
    expect((await appClient.query('SELECT id FROM payments')).rowCount).toBe(0);
    expect((await appClient.query('SELECT id FROM expenses')).rowCount).toBe(0);
    expect((await appClient.query('SELECT id FROM customers')).rowCount).toBe(0);
    await appClient.query('ROLLBACK');
  });

  it('blocks UPDATE and DELETE on issued invoices via PostgreSQL trigger', async () => {
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
    await expect(
      appClient.query('UPDATE invoices SET subtotal_paisa = 999 WHERE id = $1', [invA]),
    ).rejects.toThrow(/immutable/i);
    await appClient.query('ROLLBACK');

    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
    await expect(appClient.query('DELETE FROM invoices WHERE id = $1', [invA])).rejects.toThrow(
      /cannot be deleted/i,
    );
    await appClient.query('ROLLBACK');
  });

  it('enforces append-only audit_logs at both privilege and trigger levels', async () => {
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
    await expect(
      appClient.query("UPDATE audit_logs SET action = 'TAMPERED' WHERE tenant_id = $1", [tenantA]),
    ).rejects.toThrow(/permission denied|append-only/i);
    await appClient.query('ROLLBACK');

    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
    await expect(
      appClient.query('DELETE FROM audit_logs WHERE tenant_id = $1', [tenantA]),
    ).rejects.toThrow(/permission denied|append-only/i);
    await appClient.query('ROLLBACK');
  });

  it('rejects overlapping full-day/shift bookings and allows non-overlapping shifts via GiST constraint', async () => {
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
    await appClient.query(
      `INSERT INTO venue_reservations (tenant_id, branch_id, hall_id, booking_code, event_title, event_type, event_date_bs, event_date_ad, shift_type, event_range, blocked_range, status, created_by)
       VALUES ($1, $2, $3, 'BK-INT-FULL', 'Full Day Test', 'WEDDING', '2083-10-01', '2027-01-15', 'FULL_DAY', '[2027-01-15 01:15:00+00, 2027-01-15 17:15:00+00)'::tstzrange, '[2027-01-15 01:15:00+00, 2027-01-15 17:15:00+00)'::tstzrange, 'CONFIRMED', $4)`,
      [tenantA, branchA, hallA, userA],
    );
    // SAVEPOINT lets us assert failure then test non-overlapping shifts in same tx
    await appClient.query('SAVEPOINT sp_eve');
    await expect(
      appClient.query(
        `INSERT INTO venue_reservations (tenant_id, branch_id, hall_id, booking_code, event_title, event_type, event_date_bs, event_date_ad, shift_type, event_range, blocked_range, status, created_by)
         VALUES ($1, $2, $3, 'BK-INT-EVE', 'Evening Conflict', 'RECEPTION', '2083-10-01', '2027-01-15', 'EVENING', '[2027-01-15 10:15:00+00, 2027-01-15 17:15:00+00)'::tstzrange, '[2027-01-15 10:15:00+00, 2027-01-15 17:15:00+00)'::tstzrange, 'CONFIRMED', $4)`,
        [tenantA, branchA, hallA, userA],
      ),
    ).rejects.toMatchObject({ code: '23P01' });
    await appClient.query('ROLLBACK TO SAVEPOINT sp_eve');

    // Non-overlapping morning + evening shifts on next day must succeed
    await appClient.query(
      `INSERT INTO venue_reservations (tenant_id, branch_id, hall_id, booking_code, event_title, event_type, event_date_bs, event_date_ad, shift_type, event_range, blocked_range, status, created_by)
       VALUES
         ($1, $2, $3, 'BK-INT-MORN', 'Morning Shift', 'ENGAGEMENT', '2083-10-02', '2027-01-16', 'MORNING', '[2027-01-16 01:15:00+00, 2027-01-16 06:15:00+00)'::tstzrange, '[2027-01-16 01:15:00+00, 2027-01-16 06:15:00+00)'::tstzrange, 'CONFIRMED', $4),
         ($1, $2, $3, 'BK-INT-EVE2', 'Evening Shift', 'RECEPTION', '2083-10-02', '2027-01-16', 'EVENING', '[2027-01-16 10:15:00+00, 2027-01-16 17:15:00+00)'::tstzrange, '[2027-01-16 10:15:00+00, 2027-01-16 17:15:00+00)'::tstzrange, 'CONFIRMED', $4)`,
      [tenantA, branchA, hallA, userA],
    );

    // Custom overlap against morning shift must fail
    await appClient.query('SAVEPOINT sp_custom');
    await expect(
      appClient.query(
        `INSERT INTO venue_reservations (tenant_id, branch_id, hall_id, booking_code, event_title, event_type, event_date_bs, event_date_ad, shift_type, event_range, blocked_range, status, created_by)
         VALUES ($1, $2, $3, 'BK-INT-CUST', 'Custom Overlap', 'OTHER', '2083-10-02', '2027-01-16', 'CUSTOM', '[2027-01-16 05:00:00+00, 2027-01-16 08:00:00+00)'::tstzrange, '[2027-01-16 05:00:00+00, 2027-01-16 08:00:00+00)'::tstzrange, 'TENTATIVE_HOLD', $4)`,
        [tenantA, branchA, hallA, userA],
      ),
    ).rejects.toMatchObject({ code: '23P01' });
    await appClient.query('ROLLBACK TO SAVEPOINT sp_custom');
    await appClient.query('ROLLBACK');
  });

  it('persists opaque hashed sessions with instant revocation and verifies Argon2id + RBAC + module flags', async () => {
    const rawToken = generateOpaqueToken(32);
    const tokenHash = sha256Hex(rawToken);
    const expires = new Date(Date.now() + 3600000);

    await appClient.query('BEGIN');
    await appClient.query(
      `INSERT INTO user_sessions (user_id, active_tenant_id, token_hash, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [userA, tenantA, tokenHash, expires],
    );
    const active = await appClient.query(
      'SELECT revoked_at FROM user_sessions WHERE token_hash = $1',
      [tokenHash],
    );
    expect(active.rowCount).toBe(1);
    expect(active.rows[0].revoked_at).toBeNull();

    await appClient.query(
      'UPDATE user_sessions SET revoked_at = now() WHERE token_hash = $1',
      [tokenHash],
    );
    const revoked = await appClient.query(
      'SELECT revoked_at FROM user_sessions WHERE token_hash = $1',
      [tokenHash],
    );
    expect(revoked.rows[0].revoked_at).not.toBeNull();
    await appClient.query('ROLLBACK');

    // Verify Argon2id password check from DB row
    const userRow = await appClient.query('SELECT password_hash FROM users WHERE id = $1', [userA]);
    expect(await verifyPassword(userRow.rows[0].password_hash, 'TestPass!2026')).toBe(true);
    expect(await verifyPassword(userRow.rows[0].password_hash, 'wrong-password')).toBe(false);

    // Verify RBAC boundaries
    expect(hasPermission('KITCHEN_EVENT_STAFF', 'dashboard:view_financials')).toBe(false);
    expect(hasPermission('KITCHEN_EVENT_STAFF', 'settings:manage')).toBe(false);
    expect(hasPermission('KITCHEN_EVENT_STAFF', 'users:manage')).toBe(false);
    expect(hasPermission('KITCHEN_EVENT_STAFF', 'venue:view_profitability')).toBe(false);
    expect(hasPermission('KITCHEN_EVENT_STAFF', 'venue:view_schedule')).toBe(true);
    expect(hasPermission('CASHIER', 'settings:manage')).toBe(false);
    expect(hasPermission('CASHIER', 'users:manage')).toBe(false);
    expect(hasPermission('OWNER', 'settings:manage')).toBe(true);

    // Verify module isolation in DB
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantB]);
    const modB = await appClient.query(
      "SELECT is_enabled FROM tenant_modules WHERE tenant_id = $1 AND module_key = 'venue_banquet'",
      [tenantB],
    );
    expect(modB.rows[0]?.is_enabled).toBe(false);
    await appClient.query('ROLLBACK');
  });
});
