/**
 * One-time clean production bootstrap for the initial DX Creative Studio Platform Admin.
 *
 * Self-disables once any platform administrator exists.
 * Never creates fictional tenants, customers, invoices, or hardcoded passwords.
 *
 * Usage:
 *   BOOTSTRAP_ADMIN_EMAIL="admin@dxcreativestudio.com" \
 *   BOOTSTRAP_ADMIN_NAME="DX Platform Admin" \
 *   pnpm exec tsx scripts/bootstrap-platform-admin.ts
 */
import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import { hash } from '@node-rs/argon2';
import { Client } from 'pg';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

async function main() {
  const dbUrl = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
  const email = (process.env.BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
  const fullName = (process.env.BOOTSTRAP_ADMIN_NAME || 'DX Platform Administrator').trim();
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '');

  if (!dbUrl) throw new Error('Database URL is required.');
  if (!email || !email.includes('@')) {
    throw new Error('Set BOOTSTRAP_ADMIN_EMAIL to a valid email address.');
  }

  const client = new Client({
    connectionString: dbUrl,
    ssl: !dbUrl.includes('localhost') && !dbUrl.includes('127.0.0.1') ? { rejectUnauthorized: true } : undefined,
  });
  await client.connect();

  try {
    await client.query('BEGIN');
    const existing = await client.query<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM users WHERE is_platform_admin = TRUE`,
    );
    if ((existing.rows[0]?.c ?? 0) > 0) {
      await client.query('ROLLBACK');
      console.log('[bootstrap] Disabled: A platform administrator already exists.');
      return;
    }

    // Random unguessable placeholder password; account stays INACTIVE until invite token is used!
    const randomPass = crypto.randomBytes(32).toString('base64url');
    const pwHash = await hash(randomPass, {
      memoryCost: 19456,
      timeCost: 2,
      outputLen: 32,
      parallelism: 1,
    });

    const userRes = await client.query<{ id: string }>(
      `INSERT INTO users (email, full_name, password_hash, is_platform_admin, mfa_required, is_active)
       VALUES ($1, $2, $3, TRUE, TRUE, FALSE)
       RETURNING id`,
      [email, fullName, pwHash],
    );
    const userId = userRes.rows[0]!.id;

    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 24 * 3600000);

    await client.query(
      `INSERT INTO auth_tokens (user_id, token_type, token_hash, expires_at, metadata)
       VALUES ($1, 'INVITATION', $2, $3, '{"bootstrap":true}'::jsonb)`,
      [userId, tokenHash, expiresAt.toISOString()],
    );

    await client.query('COMMIT');
    console.log('[bootstrap] Initial platform admin created (inactive until setup completed).');
    console.log('[bootstrap] Single-use setup link (valid 24h):');
    console.log(`  ${baseUrl}/accept-invite?token=${encodeURIComponent(rawToken)}`);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('[bootstrap] FAILED:', err);
  process.exit(1);
});
