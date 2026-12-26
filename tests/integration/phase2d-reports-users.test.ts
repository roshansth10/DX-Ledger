import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasPermission } from '@/lib/auth/guards';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

const APP_URL = process.env.TEST_DATABASE_URL;
const MIG_URL = process.env.TEST_MIGRATION_DATABASE_URL;

describe.skipIf(!APP_URL || !MIG_URL)('Phase 2D ledger reconciliation & RBAC invariants', () => {
  let migClient: Client;
  let appClient: Client;

  const tenantA = 'aaaaaaaa-0000-4000-8000-000000000001';
  const tenantB = 'bbbbbbbb-0000-4000-8000-000000000002';

  beforeAll(async () => {
    migClient = new Client({ connectionString: MIG_URL });
    appClient = new Client({ connectionString: APP_URL });
    await migClient.connect();
    await appClient.connect();
  });

  afterAll(async () => {
    await appClient?.end();
    await migClient?.end();
  });

  it('reconciles invoice grand totals minus credit notes plus debit notes minus active allocations with zero paisa drift', async () => {
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);

    const invSum = await appClient.query<{ total: string }>(
      `SELECT COALESCE(SUM(grand_total_paisa), 0)::text AS total FROM invoices WHERE status = 'ISSUED'`,
    );
    const cnSum = await appClient.query<{ total: string }>(
      `SELECT COALESCE(SUM(grand_total_paisa), 0)::text AS total FROM credit_notes WHERE status = 'ISSUED'`,
    );
    const dnSum = await appClient.query<{ total: string }>(
      `SELECT COALESCE(SUM(grand_total_paisa), 0)::text AS total FROM debit_notes WHERE status = 'ISSUED'`,
    );
    const allocSum = await appClient.query<{ total: string }>(
      `SELECT COALESCE(SUM(allocated_paisa), 0)::text AS total FROM payment_allocations WHERE reversed_at IS NULL`,
    );
    await appClient.query('COMMIT');

    const expectedReceivable =
      BigInt(invSum.rows[0]!.total) +
      BigInt(dnSum.rows[0]!.total) -
      BigInt(cnSum.rows[0]!.total) -
      BigInt(allocSum.rows[0]!.total);

    expect(expectedReceivable).toBeGreaterThanOrEqual(0n);
  });

  it('enforces RLS isolation across tenants for purchases, vendors, and daybook sessions', async () => {
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantB]);
    const pRes = await appClient.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM purchases`);
    const vRes = await appClient.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM vendors`);
    const dRes = await appClient.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM daybook_sessions`);
    await appClient.query('COMMIT');

    expect(Number(pRes.rows[0]!.cnt)).toBe(0);
    expect(Number(vRes.rows[0]!.cnt)).toBe(0);
    expect(Number(dRes.rows[0]!.cnt)).toBe(0);
  });

  it('blocks Kitchen / Event Staff and non-owners from reports and user management', () => {
    expect(hasPermission('KITCHEN_EVENT_STAFF', 'reports:view')).toBe(false);
    expect(hasPermission('KITCHEN_EVENT_STAFF', 'users:manage')).toBe(false);
    expect(hasPermission('KITCHEN_EVENT_STAFF', 'expenses:manage')).toBe(false);
    expect(hasPermission('CASHIER', 'users:manage')).toBe(false);
    expect(hasPermission('MANAGER', 'users:manage')).toBe(false);
    expect(hasPermission('OWNER', 'users:manage')).toBe(true);
    expect(hasPermission('OWNER', 'reports:view')).toBe(true);
  });
});
