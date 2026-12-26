# DX Ledger — Maintenance & Operations Guide

## 1. Automated Scheduled Maintenance

DX Ledger configures a daily Vercel Cron job (`vercel.json`):
- **Schedule:** `0 2 * * *` (02:00 UTC / 07:45 NPT daily)
- **Endpoint:** `GET /api/jobs/maintenance`
- **Auth:** `Authorization: Bearer <CRON_SECRET>` (verified with `crypto.timingSafeEqual`)
- **Idempotency:** Recorded in `scheduled_job_runs`

Tasks executed:
1. Prune expired opaque sessions.
2. Prune expired/used single-use `auth_tokens`.
3. Prune stale persistent rate-limit windows.
4. Expire overdue tentative venue booking holds so halls become available automatically.

## 2. Routine Operational Checks

### Weekly
- Review **Platform Admin → System Health** (`/api/platform/health`) for DB latency, recent `scheduled_job_runs`, and compliance gate state (`COMPLIANCE_IRD_LISTING_APPROVED`).
- Verify zero unexpected `FAILED` / `UNCERTAIN` rows in CBMS outbox (once enabled).
- Check Vercel runtime logs for recurring 4xx/5xx patterns.

### Monthly
- Confirm database storage usage and connection pool metrics on Neon.
- Verify off-site encrypted backup integrity and retention compliance.
- Review active `support_access_grants` and revoke any stale grants.
- Run dependency security check (`pnpm audit --prod`).

### Quarterly
- Perform a full database restore drill on a temporary Neon branch (see `BACKUP_AND_RESTORE.md`).
- Rotate `CRON_SECRET` and verify cron execution.
- Review Platform Admin and Owner MFA enrollment status.

## 3. Dependency & Security Patching

1. Test updates on a feature branch.
2. Ensure GitHub Actions CI passes (`typecheck`, `lint`, `test:unit`, `db:migrate:test`, `test:integration`, `build`).
3. Deploy via PR merge to `main` (preview deployment smoke-tested first).
