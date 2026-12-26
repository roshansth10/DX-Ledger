# DX Ledger — Environment Variables Reference

Copy `.env.example` to `.env.local` for local development. **Never commit `.env.local` or paste real secrets into chat, docs, or Git.**

| Variable | Required | Runtime | Sensitivity | Description |
| --- | --- | --- | --- | --- |
| `DATABASE_URL` | Yes | Server runtime | Secret | Pooled PostgreSQL URL for restricted `dx_app_user` (`NOBYPASSRLS`). Use `?sslmode=require` in cloud environments. |
| `DX_DATABASE_URL` | Cloud override | Server runtime | Secret | Optional runtime override that takes precedence over Marketplace-injected `DATABASE_URL`. Guarantees restricted `dx_app_user` pooled connections and strict Production/Preview database isolation on Vercel. |
| `MIGRATION_DATABASE_URL` | Migrations only | Local / CI | Secret | Direct PostgreSQL URL for `dx_migrator` schema owner. **Never** place in Vercel runtime if avoidable. |
| `TEST_DATABASE_URL` | Tests only | Local / CI | Secret | Test DB URL for `dx_app_user` (`dx_ledger_test`). |
| `TEST_MIGRATION_DATABASE_URL` | Tests only | Local / CI | Secret | Test DB URL for `dx_migrator` (`dx_ledger_test`). |
| `APP_ENCRYPTION_KEY` | Yes | Server runtime | Secret | 32-byte key as 64 lowercase hex characters for AES-256-GCM (TOTP secrets, CBMS credentials). Generate independently per environment. |
| `SESSION_COOKIE_NAME` | Yes | Server runtime | Config | Opaque session cookie name (default: `dx_ledger_session`). |
| `NEXT_PUBLIC_APP_URL` | Yes | Client & Server | Config | Canonical public base URL used for CSRF origin checks and invitation/reset links (no trailing slash). |
| `COMPLIANCE_IRD_LISTING_APPROVED` | Yes | Server runtime | Config | Hard regulatory compliance gate. **MUST remain `false`** until official IRD software listing and approval are completed. |
| `BLOB_READ_WRITE_TOKEN` | Cloud storage | Server runtime | Secret | Vercel Blob read-write token (auto-set when linked). Leave empty locally to use `storage/venue-media/` fallback. |
| `BLOB_STORE_ACCESS` | Cloud storage | Server runtime | Config | Store-level access mode for Vercel Blob v3 (`private` default, or `public`). Must match the connected Blob store's configured access; private documents refuse upload into a `public` store. |
| `CRON_SECRET` | Yes (cloud) | Server runtime | Secret | 48+ hex char bearer secret protecting `/api/jobs/maintenance`. Verified via `crypto.timingSafeEqual`. |
| `PG_POOL_MAX` | No | Server runtime | Config | Max PostgreSQL pool connections per instance (default `10`). |
| `ALLOW_DEMO_SEED` | No | Scripts only | Config | Must remain `false`/unset in production. Prevents accidental execution of demo seed scripts. |
| `DEMO_SEED_PASSWORD` | Local dev only | Seed scripts | Secret | Password used only by local `pnpm db:seed` (never used in production). |
| `PLATFORM_ADMIN_SEED_PASSWORD` | Local dev only | Seed scripts | Secret | Password used only by local `pnpm db:seed` (never used in production). |
| `NEXT_DIST_DIR` | No | Build only | Config | Optional alternate Next.js build output dir (e.g., `.next-build`) so builds never race with a running local dev server. |

---

## Generating Cryptographically Secure Secrets

PowerShell (Windows):
```powershell
# 64 hex chars (32 bytes) for APP_ENCRYPTION_KEY
-join ((1..32) | ForEach-Object { '{0:x2}' -f (Get-Random -Maximum 256) })

# Better: Node.js CSPRNG
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
```

Store generated values directly in Vercel Environment Variables (`sensitive`) or `.env.local` — never commit or share them in plaintext.
