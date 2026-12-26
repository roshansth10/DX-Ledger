import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type PoolClient } from 'pg';
import * as schema from './schema';

export type DxDb = NodePgDatabase<typeof schema>;

let poolInstance: Pool | null = null;

function getPool(): Pool {
  if (!poolInstance) {
    const connectionString = process.env.DX_DATABASE_URL || process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error('DATABASE_URL (or DX_DATABASE_URL) is not configured in the environment.');
    }
    const isLocal =
      connectionString.includes('localhost') || connectionString.includes('127.0.0.1');
    const requiresSsl = !isLocal || connectionString.includes('sslmode=require');

    poolInstance = new Pool({
      connectionString,
      max: Number(process.env.PG_POOL_MAX ?? 10),
      idleTimeoutMillis: 20000,
      connectionTimeoutMillis: 10000,
      // Use client-side query_timeout instead of startup statement_timeout so Neon PgBouncer accepts connections
      query_timeout: 15000,
      ssl: requiresSsl ? { rejectUnauthorized: true } : undefined,
    });
  }
  return poolInstance;
}

export function getDb(): DxDb {
  return drizzle(getPool(), { schema });
}

async function runInClientTx<T>(
  client: PoolClient,
  settings: { tenantId?: string; userId?: string; isPlatformAdmin?: boolean },
  fn: (tx: DxDb, client: PoolClient) => Promise<T>,
): Promise<T> {
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('statement_timeout', '15000', true)");
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [settings.tenantId ?? '']);
    await client.query("SELECT set_config('app.current_user_id', $1, true)", [settings.userId ?? '']);
    await client.query("SELECT set_config('app.is_platform_admin', $1, true)", [
      settings.isPlatformAdmin ? 'true' : 'false',
    ]);
    const txDb = drizzle(client, { schema });
    const result = await fn(txDb, client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Executes a tenant-scoped database transaction with PostgreSQL RLS enforced
 * via transaction-local `app.current_tenant_id` (is_local = true).
 */
export async function withTenantTx<T>(
  ctx: { tenantId: string; userId: string },
  fn: (tx: DxDb, client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await getPool().connect();
  return runInClientTx(
    client,
    { tenantId: ctx.tenantId, userId: ctx.userId, isPlatformAdmin: false },
    fn,
  );
}

/**
 * Executes an anonymous public-website transaction scoped strictly to one resolved tenant
 * using the restricted runtime database role (`dx_app_user`, NOBYPASSRLS).
 */
export async function withPublicTenantTx<T>(
  tenantId: string,
  fn: (tx: DxDb, client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await getPool().connect();
  return runInClientTx(
    client,
    { tenantId, userId: '', isPlatformAdmin: false },
    fn,
  );
}

/**
 * Executes a user-scoped transaction (no active tenant) for workspace switching
 * and membership lookup after verifying session token.
 */
export async function withUserAuthTx<T>(
  userId: string,
  fn: (tx: DxDb, client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await getPool().connect();
  return runInClientTx(client, { userId, isPlatformAdmin: false }, fn);
}

/**
 * Executes a Platform Admin transaction.
 * Note: Financial & venue tables have NO platform admin RLS bypass, so this context
 * can only manage tenants, module toggles, branches, and platform audit logs.
 */
export async function withPlatformAdminTx<T>(
  adminUserId: string,
  fn: (tx: DxDb, client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await getPool().connect();
  return runInClientTx(client, { userId: adminUserId, isPlatformAdmin: true }, fn);
}

export async function pingDatabase(): Promise<boolean> {
  const client = await getPool().connect();
  try {
    await client.query('SELECT 1');
    return true;
  } finally {
    client.release();
  }
}

export async function closePool(): Promise<void> {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
  }
}
