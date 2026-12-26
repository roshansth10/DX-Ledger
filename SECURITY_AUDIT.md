# DX Ledger — Security Audit Report (Phase 5)

**Date:** 2026-12-26  
**Scope:** Full-stack audit of DX Ledger (Phases 1–5) — Next.js App Router, API routes, PostgreSQL 18 schema/RLS/roles, public venue websites, media uploads, CBMS adapter, and deployment configuration.  
**Framework:** OWASP Top 10 (2021) & OWASP ASVS Level 2 (applicable controls).

> [!IMPORTANT]
> Findings distinguish between **Resolved (verified in code/tests)**, **Partially Mitigated / Operational Gate**, and **External Prerequisite**. No sensitive credentials, secrets, or live taxpayer records appear in this report.

---

## 1. Executive Summary

DX Ledger enforces defense-in-depth at three boundaries:
1. **Transport & HTTP edge** — strict CSP, HSTS (production), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `frame-ancestors 'none'`, and `Cache-Control: no-store, private, max-age=0` on authenticated/private API routes.
2. **Application layer** — database-backed opaque sessions (SHA-256 hashed), Argon2id password hashing, TOTP MFA with encrypted secrets & recovery codes, CSRF Origin checks on mutating APIs, Zod schema validation, RBAC permission guards, and persistent PostgreSQL rate limiting.
3. **Database layer** — `dx_app_user` runtime role (`NOSUPERUSER`, `NOBYPASSRLS`, non-owner of tables), fail-closed PostgreSQL Row-Level Security (`NO FORCE` so `dx_migrator` owns schema changes safely), composite tenant-scoped foreign keys, immutable document triggers, `UPDATE`/`DELETE` revocations on append-only audit/print/history/approval logs, and GiST exclusion constraints for double-booking protection.

---

## 2. Findings & Remediation Register

| ID | Category (OWASP / ASVS) | Severity | Finding / Risk | Remediation | Status |
| --- | --- | --- | --- | --- | --- |
| SEC-01 | A01 Broken Access Control | High | Cross-tenant data exposure if tenant IDs are trusted from client headers/body. | Every tenant query executes inside `withTenantTx` / `withPublicTenantTx` setting transaction-local `app.current_tenant_id` (`SET LOCAL`) validated against session membership. RLS enforces isolation at DB layer. | Resolved |
| SEC-02 | A01 Broken Access Control | High | Unrestricted platform admin browsing of client financial records. | Support access requires explicit time-limited `support_access_grants` with audit logging and revocation endpoint (`/api/platform/support-grants`). | Resolved |
| SEC-03 | A01 Broken Access Control | High | Accidental activation of official tax billing (`APPROVED_VAT` / `CBMS_ENABLED`) before IRD approval. | Hard server env gate `COMPLIANCE_IRD_LISTING_APPROVED=false` blocks `regulatoryState` transitions (`403`) and live CBMS transmission. PDFs stamp non-tax / demo banners. | Resolved |
| SEC-04 | A02 Cryptographic Failures | High | Sensitive TOTP secrets and CBMS passwords stored in plaintext. | Encrypted server-side using AES-256-GCM (`APP_ENCRYPTION_KEY`, 32 bytes / 64 hex chars). Responses redact secrets (`redactCbmsLog`). | Resolved |
| SEC-05 | A02 Cryptographic Failures | Medium | Cloud DB traffic unencrypted in transit. | `src/db/index.ts` auto-enables TLS (`ssl: { rejectUnauthorized: true }`) for non-localhost URLs or `sslmode=require`, with bounded pool (`max: 10`) and `statement_timeout: 15000`. | Resolved |
| SEC-06 | A03 Injection / XSS | High | Malicious SVG/HTML upload or EXIF GPS leak on venue media. | Magic-byte validation (`JPEG`/`PNG`/`WEBP` only), SVG/HTML rejection, `<= 5 MB` limit, JPEG APP1/APP13/COM metadata stripping, and `X-Content-Type-Options: nosniff`. | Resolved |
| SEC-07 | A03 Injection | Medium | Formula injection in CSV statutory register exports. | Leading `=`, `+`, `-`, `@`, `\t`, `\r` characters neutralized in CSV cell exporter. | Resolved |
| SEC-08 | A04 Insecure Design / Concurrency | High | Double-booking race conditions and duplicate invoice numbering. | PostgreSQL GiST exclusion constraints (`blocked_range`) reject overlaps atomically; sequence allocation uses `SELECT ... FOR UPDATE` inside transactions with idempotency keys. | Resolved |
| SEC-09 | A05 Security Misconfiguration | Medium | Missing CSP / HSTS / API `no-store` cache headers on sensitive endpoints. | Added CSP (Next.js, Google Fonts, Vercel Blob, GSAP compatible), production HSTS, and `Cache-Control: no-store, private, max-age=0` on `/api/((?!public/v/[^/]+/media/).*)` in `next.config.ts`. | Resolved |
| SEC-10 | A07 Auth Failures | High | Demo seed accounts or default passwords in production. | Production guards in all `seed*.ts` scripts (`NODE_ENV === 'production' && ALLOW_DEMO_SEED !== 'true'`). Clean onboarding issues CSPRNG 32-byte single-use invite tokens (`auth_tokens`, SHA-256 hashed). | Resolved |
| SEC-11 | A07 Auth Failures | High | Platform admin accounts without MFA enforcement. | `users.mfa_required` column added and backfilled `TRUE` for all platform admins; MFA recovery codes hashed and single-use. | Resolved |
| SEC-12 | A07 Auth Failures | Medium | Password reset & invite token replay or user enumeration. | Single-use SHA-256 hashed tokens with expiry, checked atomically on consumption; `forgot-password` returns uniform generic response. | Resolved |
| SEC-13 | A08 Software & Data Integrity | High | Local filesystem storage unsuitable for multi-instance serverless deployments. | Upgraded `src/lib/media-storage.ts` to dual `@vercel/blob` adapter (`access: 'public'` vs `'private'`), plus authenticated `/api/storage/private/[assetId]` endpoint. | Resolved |
| SEC-14 | A08 / Cron Abuse | Medium | Unauthenticated invocation of `/api/jobs/maintenance`. | Requires `Authorization: Bearer <CRON_SECRET>` verified via `crypto.timingSafeEqual`, plus `scheduled_job_runs` idempotency guard. | Resolved |
| SEC-15 | A04 / Public Abuse | Medium | Public inquiry spam and bot submissions. | Honeypot field, persistent PostgreSQL rate limiting, strict Zod validation, idempotency keys, HTML stripping, and tenant-safe public projections. Cloudflare Turnstile / Vercel BotID recommended before high-traffic public launch. | Partially Mitigated |
| SEC-16 | A09 Logging & Monitoring | Medium | Outbound transactional email delivery not yet wired for password reset / invites. | Tokens are generated safely and surfaced through admin onboarding or operational workflows; connect Resend/SES before wide commercial self-service. | External Prerequisite |
| SEC-17 | A09 Logging & Monitoring | Medium | External error tracking & uptime alerting (e.g., Sentry / Better Stack). | Health endpoint `/api/platform/health` active; connect external uptime monitor and log drain after production deployment. | External Prerequisite |
| SEC-18 | Legal / Regulatory | Critical | Official IRD electronic billing approval & taxpayer CBMS credentials. | Technical readiness complete; live VAT tax-invoice issuance and CBMS API calls remain hard-blocked until external approval completes. | External Prerequisite |

---

## 3. Connection Pooling & Tenant Context Verification

Because serverless deployments reuse PostgreSQL connections across requests:
- `withTenantTx` and `withPublicTenantTx` always execute `SET LOCAL app.current_tenant_id = ...` inside an explicit transaction block (`BEGIN ... COMMIT/ROLLBACK`).
- PostgreSQL automatically reverts `SET LOCAL` values at transaction end, preventing cross-request context bleed on pooled connections.
- `tests/integration/phase5-production.test.ts` runs concurrent `Promise.all` requests across multiple tenants to verify zero cross-tenant leakage under pooled execution.

---

## 4. Residual Pre-Launch Recommendations

1. Enable **Cloudflare Turnstile** or **Vercel BotID** on `/api/public/v/[tenantSlug]/inquiries` if public marketing traffic ramps up.
2. Wire a transactional email provider (e.g., Resend / AWS SES) with SPF, DKIM, and DMARC for automated password reset & invite delivery.
3. Attach external error reporting (Sentry / Vercel Log Drains) and configure uptime alerts on `/api/platform/health`.
4. Perform an independent external penetration test prior to onboarding high-volume enterprise tax-billing clients.
