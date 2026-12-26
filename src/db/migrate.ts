import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';

// Load .env.local explicitly so CLI scripts match Next.js env behavior
dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
if (process.argv.includes('--neon')) {
  dotenv.config({ path: path.resolve(process.cwd(), '.env.neon.local'), override: false });
}

async function runMigrations() {
  const isTest = process.argv.includes('--test');
  const url = isTest ? process.env.TEST_MIGRATION_DATABASE_URL : process.env.MIGRATION_DATABASE_URL;

  if (!url) {
    const varName = isTest ? 'TEST_MIGRATION_DATABASE_URL' : 'MIGRATION_DATABASE_URL';
    throw new Error(`${varName} is not set. Run scripts/setup-postgres.ps1 first.`);
  }

  const isLocal = url.includes('localhost') || url.includes('127.0.0.1');
  const requiresSsl = !isLocal || url.includes('sslmode=require');
  const client = new Client({
    connectionString: url,
    ssl: requiresSsl ? { rejectUnauthorized: true } : undefined,
  });
  await client.connect();

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS _dx_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);

    const drizzleDir = path.resolve(process.cwd(), 'drizzle');
    const files = fs
      .readdirSync(drizzleDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    for (const file of files) {
      const check = await client.query('SELECT 1 FROM _dx_migrations WHERE filename = $1', [file]);
      if (check.rowCount && check.rowCount > 0) {
        console.log(`[migrate] Skipping already applied: ${file}`);
        continue;
      }

      const sql = fs.readFileSync(path.join(drizzleDir, file), 'utf8');
      console.log(`[migrate] Applying: ${file}`);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO _dx_migrations (filename) VALUES ($1)', [file]);
        await client.query('COMMIT');
        console.log(`[migrate] Applied: ${file}`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }

    console.log(`[migrate] Complete (${isTest ? 'test' : 'dev'} database).`);
  } finally {
    await client.end();
  }
}

runMigrations().catch((err) => {
  console.error('[migrate] Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
