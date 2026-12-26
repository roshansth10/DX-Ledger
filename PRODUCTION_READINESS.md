# DX Ledger — Production Readiness Checklist

**Product:** DX Ledger by DX Creative Studio  
**Version / Phase:** Phase 5 — Production Readiness  
**Compliance Mode:** Non-Tax / Pre-IRD Approval (`COMPLIANCE_IRD_LISTING_APPROVED=false`)

---

## 1. Application & Security Readiness

- [x] Multi-tenant architecture with backend + PostgreSQL RLS isolation (`dx_app_user`, `NOBYPASSRLS`)
- [x] Opaque database-backed sessions (SHA-256 hashed), Argon2id passwords, CSRF origin validation
- [x] TOTP MFA + hashed recovery codes + `mfa_required` enforced for Platform Admins
- [x] Single-use invite, password reset, and password change lifecycle (`/accept-invite`, `/forgot-password`, `/reset-password`, Settings → Security)
- [x] Commercial UI cleanup — unnecessary demo banners, sample login instructions, and dev placeholders removed from business UI
- [x] Non-tax / demo compliance stamps preserved on unapproved invoices and PDFs
- [x] Devanagari font (`NotoSansDevanagari-Regular.ttf`, SIL OFL) bundled for Nepali text rendering in PDFs
- [x] Security headers: CSP, HSTS (prod), `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `frame-ancestors 'none'`, API `no-store` caching
- [x] Platform Admin clean client onboarding (zero fictional records, single-use owner invite link)
- [x] Support access grants (`support_access_grants`) time-limited & auditable
- [x] Production guards block demo seed scripts (`ALLOW_DEMO_SEED !== 'true'`)

## 2. Database & Infrastructure Readiness

- [x] Additive migrations `0001`–`0011` preserved intact
- [x] Least-privilege separation: `dx_migrator` (schema owner, `rolsuper=f`, `rolcreatedb=f`) vs `dx_app_user` (runtime, `NOBYPASSRLS`)
- [x] Cloud PostgreSQL TLS auto-detection, bounded pool (`max: 10`), `statement_timeout: 15000`
- [x] Dual `@vercel/blob` storage adapter (public media vs private authenticated documents) with local fallback
- [x] Scheduled maintenance endpoint `/api/jobs/maintenance` protected by `CRON_SECRET` + idempotent `scheduled_job_runs`
- [x] `vercel.json` daily cron configured (`0 2 * * *`)
- [x] GitHub Actions CI workflow (`.github/workflows/ci.yml`) configured for typecheck, lint, unit, migration, integration, and build
- [x] Local pre-Phase-5 backup verified via `pg_restore --list` and `--file=-` stream validation (see `BACKUP_AND_RESTORE.md`)

## 3. Cloud Deployment Status

- [x] Source code prepared for `https://github.com/roshansth10/DX-Ledger.git`
- [ ] **Pending User Action:** Attach **Neon PostgreSQL (Free Tier, `ap-southeast-1` Singapore)** in Vercel Marketplace / Dashboard (never provision paid resources without approval)
- [ ] Apply migrations `0001`–`0011` to clean staging & production cloud databases
- [ ] Run `scripts/bootstrap-platform-admin.ts` once against clean production database and immediately enroll MFA
- [ ] Trigger production Vercel deployment and run live HTTPS smoke tests
- [ ] Configure custom domain `ledger.dxcreativestudio.com` (only after user DNS approval)

## 4. Regulatory & External Prerequisites (Separate from Code Deployment)

- [ ] IRD Electronic Billing Software Listing & approval (see `IRD_APPROVAL_GUIDE.md` & `COMPLIANCE_CHECKLIST.md`)
- [ ] Nepalese CA sign-off on advance-payment tax point, rounding policy, and statutory register formats
- [ ] Official taxpayer IRD CBMS API credentials and sandbox verification
- [ ] Transactional email service (Resend / AWS SES) for automated invite & reset emails
- [ ] External uptime monitoring & error tracking (Sentry / Better Stack)
- [ ] Optional CAPTCHA / Vercel BotID on public venue inquiry endpoint
