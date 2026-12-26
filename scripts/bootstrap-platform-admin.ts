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
import fs from 'node:fs';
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
    const setupUrl = `${baseUrl}/accept-invite?token=${encodeURIComponent(rawToken)}`;
    const handoverFile = (process.env.HANDOVER_FILE || '').trim();
    console.log('[bootstrap] Initial platform admin created (inactive until setup completed).');
    if (handoverFile) {
      const targetPath = path.resolve(process.cwd(), handoverFile);
      const block = [
        '============================================================',
        'DX LEDGER — PRIVATE PLATFORM ADMINISTRATOR SETUP (ONE-TIME)',
        '============================================================',
        `Name:        ${fullName}`,
        `Email:       ${email}`,
        `Role:        PLATFORM_ADMIN (MFA MANDATORY)`,
        `Expires:     ${expiresAt.toISOString()} (24 hours)`,
        `Setup Link:  ${setupUrl}`,
        '',
        'Instructions:',
        '1. Open the Setup Link above to choose your own strong password.',
        '2. Sign in at /login with your email and new password.',
        '3. You will be prompted immediately to enroll TOTP MFA on /platform-admin.',
        '4. Save your MFA recovery codes offline and delete this file after setup.',
        '',
      ].join('\n');
      fs.appendFileSync(targetPath, block, 'utf8');
      console.log(`[bootstrap] Activation link saved privately to ${handoverFile} (not printed to stdout).`);
    } else {
      console.log('[bootstrap] Single-use setup link (valid 24h):');
      console.log(`  ${setupUrl}`);
    }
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
