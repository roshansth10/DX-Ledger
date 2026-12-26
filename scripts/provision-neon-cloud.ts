/**
 * Turnkey Cloud Neon Provisioning Script for DX Ledger (Phase 5).
 *
 * Reads NEON_ADMIN_UNPOOLED_URL from process env or gitignored `.env.neon.local`.
 * Creates isolated databases (`dx_ledger_prod`, `dx_ledger_preview`, `dx_ledger_cloud_test`)
 * and least-privilege roles (`dx_migrator`, `dx_app_user`) WITHOUT modifying or dropping `neondb`.
 *
 * Writes derived pooled/unpooled URLs ONLY to gitignored `.env.neon.local` and NEVER logs
 * passwords or raw connection strings.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';

const NEON_ENV_PATH = path.resolve(process.cwd(), '.env.neon.local');
dotenv.config({ path: NEON_ENV_PATH });

const TARGET_DBS = ['dx_ledger_prod', 'dx_ledger_preview', 'dx_ledger_cloud_test'] as const;

function sanitizePgIdent(name: string): string {
  if (!/^[a-z][a-z0-9_]*$/.test(name)) {
    throw new Error(`Unsafe SQL identifier: ${name}`);
  }
  return `"${name}"`;
}

function escapeSqlLiteral(val: string): string {
  return `'${val.replace(/'/g, "''")}'`;
}

function deriveHostVariants(unpooledHost: string): { unpooled: string; pooled: string } {
  if (unpooledHost.includes('-pooler.')) {
    return {
      unpooled: unpooledHost.replace('-pooler.', '.'),
      pooled: unpooledHost,
    };
  }
  const dotIdx = unpooledHost.indexOf('.');
  if (dotIdx === -1) {
    return { unpooled: unpooledHost, pooled: unpooledHost };
  }
  return {
    unpooled: unpooledHost,
    pooled: `${unpooledHost.slice(0, dotIdx)}-pooler${unpooledHost.slice(dotIdx)}`,
  };
}

function buildConnUrl(params: {
  user: string;
  password: string;
  host: string;
  port: string;
  dbName: string;
}): string {
  const u = encodeURIComponent(params.user);
  const p = encodeURIComponent(params.password);
  const portPart = params.port ? `:${params.port}` : '';
  return `postgresql://${u}:${p}@${params.host}${portPart}/${params.dbName}?sslmode=require`;
}

function upsertEnvFile(filePath: string, updates: Record<string, string>) {
  const existingLines = fs.existsSync(filePath)
    ? fs.readFileSync(filePath, 'utf8').split(/\r?\n/)
    : [];
  const handled = new Set<string>();
  const out: string[] = [];

  for (const line of existingLines) {
    const m = /^([A-Z0-9_]+)=/.exec(line);
    if (m && m[1] && Object.prototype.hasOwnProperty.call(updates, m[1])) {
      out.push(`${m[1]}=${updates[m[1]]}`);
      handled.add(m[1]);
    } else if (line.length > 0 || out.length > 0) {
      out.push(line);
    }
  }

  for (const [k, v] of Object.entries(updates)) {
    if (!handled.has(k)) {
      out.push(`${k}=${v}`);
    }
  }

  fs.writeFileSync(filePath, `${out.join('\n').trim()}\n`, 'utf8');
}

async function main() {
  const rawAdminUrl = (process.env.NEON_ADMIN_UNPOOLED_URL || '').trim();
  if (!rawAdminUrl) {
    throw new Error(
      'NEON_ADMIN_UNPOOLED_URL is missing. Add it to gitignored .env.neon.local (never paste secrets in chat).',
    );
  }

  const parsed = new URL(rawAdminUrl);
  const { unpooled: unpooledHost, pooled: pooledHost } = deriveHostVariants(parsed.hostname);
  const adminUser = decodeURIComponent(parsed.username);
  const port = parsed.port || '5432';
  const adminBaseUrl = buildConnUrl({
    user: adminUser,
    password: decodeURIComponent(parsed.password),
    host: unpooledHost,
    port,
    dbName: parsed.pathname.replace(/^\//, '') || 'neondb',
  });

  console.log(`[neon-provision] Connecting to host=${unpooledHost} as admin role=${adminUser}`);

  const adminClient = new Client({
    connectionString: adminBaseUrl,
    ssl: { rejectUnauthorized: true },
  });
  await adminClient.connect();

  const migPassword = crypto.randomBytes(24).toString('base64url');
  const appPassword = crypto.randomBytes(24).toString('base64url');

  try {
    const info = await adminClient.query<{ version: string; current_user: string; current_database: string }>(
      'SELECT version(), current_user, current_database()',
    );
    const row = info.rows[0]!;
    console.log(
      `[neon-provision] Connected: db=${row.current_database}, user=${row.current_user}, pg=${row.version.split(' ').slice(0, 2).join(' ')}`,
    );

    // 1. Create or rotate restricted roles (NOSUPERUSER, NOBYPASSRLS, NOCREATEDB, NOCREATEROLE)
    for (const [role, pwd] of [
      ['dx_migrator', migPassword],
      ['dx_app_user', appPassword],
    ] as const) {
      const exists = await adminClient.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);
      if (exists.rowCount && exists.rowCount > 0) {
        await adminClient.query(
          `ALTER ROLE ${sanitizePgIdent(role)} WITH LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD ${escapeSqlLiteral(pwd)}`,
        );
        console.log(`[neon-provision] Updated restricted role: ${role}`);
      } else {
        await adminClient.query(
          `CREATE ROLE ${sanitizePgIdent(role)} WITH LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD ${escapeSqlLiteral(pwd)}`,
        );
        console.log(`[neon-provision] Created restricted role: ${role}`);
      }
    }

    // One-way grant so admin can transfer public schema ownership to dx_migrator (PostgreSQL 16+)
    await adminClient.query(`GRANT dx_migrator TO ${sanitizePgIdent(adminUser)}`);

    // Verify role flags
    const flags = await adminClient.query<{
      rolname: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
      rolcreatedb: boolean;
      rolcreaterole: boolean;
    }>(
      `SELECT rolname, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole
       FROM pg_roles WHERE rolname IN ('dx_migrator', 'dx_app_user') ORDER BY rolname`,
    );
    for (const f of flags.rows) {
      console.log(
        `[neon-provision] Role ${f.rolname}: super=${f.rolsuper} bypassrls=${f.rolbypassrls} createdb=${f.rolcreatedb} createrole=${f.rolcreaterole}`,
      );
      if (f.rolsuper || f.rolbypassrls || f.rolcreatedb || f.rolcreaterole) {
        throw new Error(`Role ${f.rolname} unexpectedly has elevated privileges!`);
      }
    }

    // 2. Create isolated databases (never drops or modifies existing neondb)
    for (const dbName of TARGET_DBS) {
      const exists = await adminClient.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
      if (exists.rowCount && exists.rowCount > 0) {
        console.log(`[neon-provision] Database already exists: ${dbName}`);
      } else {
        await adminClient.query(`CREATE DATABASE ${sanitizePgIdent(dbName)}`);
        console.log(`[neon-provision] Created database: ${dbName}`);
      }
      await adminClient.query(`GRANT CONNECT ON DATABASE ${sanitizePgIdent(dbName)} TO dx_migrator, dx_app_user`);
      await adminClient.query(`REVOKE CREATE ON DATABASE ${sanitizePgIdent(dbName)} FROM PUBLIC`);
    }
  } finally {
    await adminClient.end();
  }

  // 3. Configure extensions and schema ownership in each isolated database
  for (const dbName of TARGET_DBS) {
    const dbAdminUrl = buildConnUrl({
      user: adminUser,
      password: decodeURIComponent(parsed.password),
      host: unpooledHost,
      port,
      dbName,
    });
    const dbClient = new Client({
      connectionString: dbAdminUrl,
      ssl: { rejectUnauthorized: true },
    });
    await dbClient.connect();
    try {
      await dbClient.query('CREATE EXTENSION IF NOT EXISTS pgcrypto');
      await dbClient.query('CREATE EXTENSION IF NOT EXISTS btree_gist');
      await dbClient.query('ALTER SCHEMA public OWNER TO dx_migrator');
      await dbClient.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
      await dbClient.query('REVOKE CREATE ON SCHEMA public FROM dx_app_user');
      await dbClient.query('GRANT USAGE ON SCHEMA public TO dx_app_user');
      await dbClient.query('GRANT USAGE, CREATE ON SCHEMA public TO dx_migrator');
      console.log(`[neon-provision] Initialized extensions & schema grants on: ${dbName}`);
    } finally {
      await dbClient.end();
    }
  }

  // 4. Write derived URLs ONLY to gitignored `.env.neon.local`
  upsertEnvFile(NEON_ENV_PATH, {
    PROD_DATABASE_URL: buildConnUrl({
      user: 'dx_app_user',
      password: appPassword,
      host: pooledHost,
      port,
      dbName: 'dx_ledger_prod',
    }),
    PROD_MIGRATION_DATABASE_URL: buildConnUrl({
      user: 'dx_migrator',
      password: migPassword,
      host: unpooledHost,
      port,
      dbName: 'dx_ledger_prod',
    }),
    PREVIEW_DATABASE_URL: buildConnUrl({
      user: 'dx_app_user',
      password: appPassword,
      host: pooledHost,
      port,
      dbName: 'dx_ledger_preview',
    }),
    PREVIEW_MIGRATION_DATABASE_URL: buildConnUrl({
      user: 'dx_migrator',
      password: migPassword,
      host: unpooledHost,
      port,
      dbName: 'dx_ledger_preview',
    }),
    CLOUD_TEST_DATABASE_URL: buildConnUrl({
      user: 'dx_app_user',
      password: appPassword,
      host: pooledHost,
      port,
      dbName: 'dx_ledger_cloud_test',
    }),
    CLOUD_TEST_MIGRATION_DATABASE_URL: buildConnUrl({
      user: 'dx_migrator',
      password: migPassword,
      host: unpooledHost,
      port,
      dbName: 'dx_ledger_cloud_test',
    }),
  });

  console.log(`[neon-provision] SUCCESS. Isolated URLs written to gitignored .env.neon.local`);
  console.log(`[neon-provision] Pooled host:   ${pooledHost} (dx_app_user)`);
  console.log(`[neon-provision] Unpooled host: ${unpooledHost} (dx_migrator)`);
}

main().catch((err) => {
  console.error('[neon-provision] FAILED:', err instanceof Error ? err.message : err);
  process.exit(1);
});
