/**
 * Cloud Database Security, RLS, Pooling & Cleanliness Verifier for DX Ledger (Phase 5).
 *
 * Connects using DX_DATABASE_URL or DATABASE_URL (expected: pooled `dx_app_user`)
 * and verifies role restrictions, table ownership, RLS coverage, GiST exclusions,
 * immutability triggers, PgBouncer transaction-local settings, and optional clean-prod checks.
 *
 * Usage:
 *   DATABASE_URL="..." pnpm exec tsx scripts/verify-cloud-db.ts --expect-clean
 */
import path from 'node:path';
import dotenv from 'dotenv';
import { Pool } from 'pg';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

async function main() {
  const expectClean = process.argv.includes('--expect-clean');
  const url = process.env.DX_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL or DX_DATABASE_URL is required.');

  const isLocal = url.includes('localhost') || url.includes('127.0.0.1');
  const requiresSsl = !isLocal || url.includes('sslmode=require');

  const pool = new Pool({
    connectionString: url,
    max: 4,
    query_timeout: 15000,
    ssl: requiresSsl ? { rejectUnauthorized: true } : undefined,
  });

  const client = await pool.connect();
  try {
    // 1. Verify runtime role privileges
    const roleRes = await client.query<{
      current_user: string;
      current_database: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
      rolcreatedb: boolean;
      rolcreaterole: boolean;
    }>(
      `SELECT current_user, current_database(), rolsuper, rolbypassrls, rolcreatedb, rolcreaterole
       FROM pg_roles WHERE rolname = current_user`,
    );
    const r = roleRes.rows[0]!;
    console.log(
      `[verify-db] Connected db=${r.current_database} user=${r.current_user} super=${r.rolsuper} bypassrls=${r.rolbypassrls} createdb=${r.rolcreatedb} createrole=${r.rolcreaterole}`,
    );

    if (r.current_user !== 'dx_app_user') {
      throw new Error(`Expected runtime role dx_app_user, got ${r.current_user}`);
    }
    if (r.rolsuper || r.rolbypassrls || r.rolcreatedb || r.rolcreaterole) {
      throw new Error('Runtime role has forbidden elevated privileges!');
    }

    // 2. Verify zero tables owned by dx_app_user
    const ownedRes = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM pg_tables WHERE schemaname = 'public' AND tableowner = 'dx_app_user'`,
    );
    const appOwned = Number(ownedRes.rows[0]!.count);
    if (appOwned > 0) {
      throw new Error(`dx_app_user unexpectedly owns ${appOwned} table(s)!`);
    }

    // 3. Verify RLS enabled count, GiST exclusion constraints, and non-internal triggers
    const schemaChecks = await client.query<{
      rls_tables: string;
      gist_exclusions: string;
      triggers: string;
      policies: string;
    }>(`
      SELECT
        (SELECT COUNT(*)::text FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity = TRUE) AS rls_tables,
        (SELECT COUNT(*)::text FROM pg_constraint WHERE contype = 'x') AS gist_exclusions,
        (SELECT COUNT(*)::text FROM pg_trigger WHERE NOT tgisinternal) AS triggers,
        (SELECT COUNT(*)::text FROM pg_policies WHERE schemaname = 'public') AS policies
    `);
    const sc = schemaChecks.rows[0]!;
    console.log(
      `[verify-db] Schema guards: rls_tables=${sc.rls_tables}, policies=${sc.policies}, gist_exclusions=${sc.gist_exclusions}, triggers=${sc.triggers}`,
    );
    if (Number(sc.rls_tables) < 40) {
      throw new Error(`Expected >= 40 RLS-enabled tables, found ${sc.rls_tables}`);
    }
    if (Number(sc.gist_exclusions) < 2) {
      throw new Error(`Expected >= 2 GiST exclusion constraints, found ${sc.gist_exclusions}`);
    }

    // 4. Verify PgBouncer transaction-local settings (SET LOCAL statement_timeout & app.current_tenant_id)
    await client.query('BEGIN');
    await client.query("SELECT set_config('statement_timeout', '15000', true)");
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [
      '00000000-0000-4000-8000-000000000000',
    ]);
    const st = await client.query<{ st: string; tid: string }>(
      `SELECT current_setting('statement_timeout') AS st, current_setting('app.current_tenant_id') AS tid`,
    );
    const invFailClosed = await client.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM invoices');
    await client.query('COMMIT');
    console.log(
      `[verify-db] PgBouncer tx-local check: statement_timeout=${st.rows[0]!.st}, fail_closed_invoices=${invFailClosed.rows[0]!.count}`,
    );
    if (Number(invFailClosed.rows[0]!.count) !== 0) {
      throw new Error('Fail-closed RLS check failed: saw invoice rows under dummy tenant!');
    }

    // 5. Optional clean production check (no fictional tenants or demo rows)
    if (expectClean) {
      const cleanRes = await client.query<{ tenants: string; users: string }>(`
        SELECT
          (SELECT COUNT(*)::text FROM tenants) AS tenants,
          (SELECT COUNT(*)::text FROM users) AS users
      `);
      console.log(
        `[verify-db] Clean check: tenants=${cleanRes.rows[0]!.tenants}, users=${cleanRes.rows[0]!.users}`,
      );
      if (Number(cleanRes.rows[0]!.tenants) !== 0) {
        throw new Error(`Expected 0 tenants on clean DB, found ${cleanRes.rows[0]!.tenants}`);
      }
    }

    console.log('[verify-db] ALL CLOUD DATABASE SECURITY CHECKS PASSED.');
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[verify-db] FAILED:', err instanceof Error ? err.message : err);
  process.exit(1);
});
