# DX Ledger — Incident Response Runbook

## 1. Severity Levels

| Severity | Examples | Target Initial Response |
| --- | --- | --- |
| **P1 — Critical** | Cross-tenant data exposure, leaked credentials/encryption key, total outage, suspected database tampering | Immediate (≤ 15 min) |
| **P2 — High** | Payment/invoice issuance failure, booking conflict error, CBMS outage (when live), elevated 5xx errors | ≤ 1 hour |
| **P3 — Medium** | Non-critical UI bug, single-tenant media upload failure, delayed cron run | Next business day |

## 2. Immediate Containment Actions

### Suspected Credential or Secret Compromise
1. Rotate affected secret immediately in Vercel Environment Variables (`APP_ENCRYPTION_KEY` requires coordinated re-encryption of stored TOTP/CBMS ciphertext — preserve old key offline until re-encrypted).
2. Rotate `CRON_SECRET`, `BLOB_READ_WRITE_TOKEN`, or `dx_app_user` password as applicable.
3. Revoke active sessions in PostgreSQL (`DELETE FROM sessions;` via authorized admin session) to force re-authentication.
4. Inspect `audit_logs` and `scheduled_job_runs` for unauthorized activity.

### Suspected Cross-Tenant Exposure / Access Control Bug
1. Suspend affected API route or deploy instant Vercel rollback to last known-good build.
2. Confirm `dx_app_user` has `rolbypassrls = f` and `rolsuper = f`.
3. Inspect recent deployments and audit logs to determine exact scope and affected tenants.
4. Notify affected business owners promptly with factual scope and remediation timeline.

### Database Outage / Corruption
1. Check Neon / PostgreSQL provider status and `/api/platform/health`.
2. Do **not** run destructive SQL fixes in production.
3. Restore to a clean branch/database using `BACKUP_AND_RESTORE.md` if corruption is confirmed, reconcile financial totals, and switch traffic only after verification.

## 3. Post-Incident Review

Within 48 hours of resolving a P1/P2 incident, record:
- Timeline (detection, containment, resolution)
- Root cause and blast radius
- Corrective code/infrastructure fix and regression test added
- Communication log with affected tenants
