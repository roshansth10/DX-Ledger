# DX Ledger — Deployment Guide

This guide describes deploying DX Ledger to **GitHub + Vercel + Neon PostgreSQL + Vercel Blob**.

---

## 1. Architecture Summary

- **Repository:** `https://github.com/roshansth10/DX-Ledger.git` (`main` branch)
- **Hosting:** Vercel (Next.js App Router, HTTPS automatic, scheduled cron via `vercel.json`)
- **Database:** Managed PostgreSQL 17/18 (e.g., **Neon PostgreSQL**, region `ap-southeast-1` Singapore for low latency to Nepal)
- **Storage:** Vercel Blob (`dx-ledger-media`, region `sin1`) for public venue images & private documents
- **Environment Isolation:** Separate databases and secrets for `local`, `test` (CI), `preview` (staging), and `production`.

---

## 2. Cloud PostgreSQL Setup (Neon)

1. Attach **Neon PostgreSQL** via the Vercel Marketplace inside the `dx-ledger` project (or create a Neon project in Singapore `ap-southeast-1`).
2. Verify required extensions are supported: `pgcrypto`, `btree_gist`.
3. Create **two separate database roles** (never run the Next.js app as the Neon admin/owner role):
   - `dx_migrator` — owns schema tables, executes migrations `0001`–`0011` via the **direct (unpooled)** connection string (`MIGRATION_DATABASE_URL`).
   - `dx_app_user` — `LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`, granted least-privilege rights via migration `0002` / `0005` / `0007` / `0009` / `0011`. Used by the Vercel runtime via the **pooled** connection string (`DATABASE_URL`).
4. Ensure `?sslmode=require` is present in both connection strings.

---

## 3. Environment Variables (Vercel)

Configure variables per environment (`production` and `preview` separately). See `ENVIRONMENT_VARIABLES.md` for the full reference:
- `DATABASE_URL` (pooled, `dx_app_user`, **sensitive**)
- `APP_ENCRYPTION_KEY` (64 hex chars, unique per env, **sensitive**)
- `CRON_SECRET` (48 hex chars, **sensitive**)
- `BLOB_READ_WRITE_TOKEN` (auto-populated when Vercel Blob is linked)
- `SESSION_COOKIE_NAME=dx_ledger_session`
- `NEXT_PUBLIC_APP_URL=https://<your-domain>`
- `COMPLIANCE_IRD_LISTING_APPROVED=false` (keep `false` until IRD approval is verified!)

> [!CAUTION]
> **Never** store `MIGRATION_DATABASE_URL` in the normal Vercel runtime environment. Keep it in a secure local/CI secret used only during controlled migration runs.

---

## 4. First-Time Production Database Initialization

1. Back up or snapshot the empty cloud DB.
2. Run migrations **in order** from a trusted machine or CI runner:
   ```powershell
   $env:MIGRATION_DATABASE_URL = "<DIRECT_NEON_MIGRATOR_URL>"
   pnpm db:migrate
   ```
   (Verify `0001` through `0011` applied cleanly with zero errors.)
3. **Do NOT run `pnpm db:seed` in production.** Production guards automatically block demo seeds.
4. Bootstrap the **first Platform Administrator** account (runs once; self-disables once any platform admin exists):
   ```powershell
   $env:DATABASE_URL = "<POOLED_OR_DIRECT_DX_APP_USER_URL>"
   $env:NEXT_PUBLIC_APP_URL = "https://<your-production-domain>"
   pnpm tsx scripts/bootstrap-platform-admin.ts --email admin@dxcreativestudio.com --name "DX Platform Admin"
   ```
   Open the printed one-time `/accept-invite?token=...` link immediately, set a strong password, and **enroll TOTP MFA** before using platform administration.

---

## 5. Deploy & Smoke Test

1. Push verified commits to `main` (Vercel deploys automatically via Git integration).
2. Confirm `/api/platform/health` responds `200 OK` with `db: ok` (authenticated as Platform Admin).
3. Verify HTTP security headers (`Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options`, `Cache-Control: no-store` on `/api/*`).
4. Verify `/login`, `/forgot-password`, and onboarding of the first real client workspace.
5. Verify Vercel Cron invokes `/api/jobs/maintenance` cleanly (or test manually with `Authorization: Bearer <CRON_SECRET>`).
6. Attach custom domain (e.g., `ledger.dxcreativestudio.com`) only after DNS ownership and HTTPS verification are approved.

---

## 6. Rollback Procedure

- **Application rollback:** Promote the previous known-good deployment in Vercel Dashboard → Deployments → Instant Rollback.
- **Database rollback:** Additive migrations should maintain backward compatibility where possible. If a schema rollback is required, restore from the pre-migration Neon snapshot / `pg_dump` backup using `DATABASE_MIGRATION_GUIDE.md` and `BACKUP_AND_RESTORE.md`.
