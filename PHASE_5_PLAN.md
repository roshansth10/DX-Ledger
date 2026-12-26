# DX Ledger — Phase 5 Plan: Production Readiness, IRD Compliance & Deployment

**Goal:** Transform DX Ledger by DX Creative Studio into a secure, commercially presentable, cloud-hosted multi-tenant SaaS product deployed on **Vercel** (`dx-ledger`), backed by **Neon PostgreSQL** (Singapore) and **Vercel Blob** (`sin1`), sourced from **GitHub** (`https://github.com/roshansth10/DX-Ledger.git`).

---

## 1. Environment Separation & Zero-Surprise Policy

| Environment | Database | Storage | Demo Seeds | Regulatory Gate |
| --- | --- | --- | --- | --- |
| Local Development | Local PG 18 (`dx_ledger`) | Local disk (`storage/`) | Enabled manually | `COMPLIANCE_IRD_LISTING_APPROVED=false` |
| Automated Testing | Local PG 18 / CI PG 17 (`dx_ledger_test`) | Mock / local temp | Test fixtures only | `COMPLIANCE_IRD_LISTING_APPROVED=false` |
| Preview / Staging | Isolated cloud branch | Vercel Blob (preview) | Manual only | `COMPLIANCE_IRD_LISTING_APPROVED=false` |
| Production | Clean Neon PostgreSQL (`dx_app_user` / `dx_migrator`) | Vercel Blob (`sin1`) | **Hard-blocked** | `COMPLIANCE_IRD_LISTING_APPROVED=false` until official approval |

---

## 2. Milestones

- **5A — Commercial Cleanup & Auth Lifecycle:** Additive migrations `0010`–`0011`, remove unnecessary demo/dev UI labels (while strictly retaining non-tax/demo document stamps), invitation & password reset/change flows, MFA enforcement flag for platform admins, clean business onboarding & platform administration upgrades, one-time platform admin bootstrap script.
- **5B — Security Hardening:** Strict CSP, HSTS, API `Cache-Control: no-store`, TLS + bounded pooling + statement timeout in `src/db/index.ts`, comprehensive OWASP ASVS/Top 10 audit in `SECURITY_AUDIT.md`.
- **5C — IRD Compliance & Nepali PDFs:** SIL OFL Devanagari font registration in `pdfkit`, official IRD CBMS adapter (`src/modules/billing/cbms.ts`) matching `https://cbapi.ird.gov.np/api/bill` & `/api/billreturn` with AES-256-GCM credentials, transactional outbox, redacted logs, `UNCERTAIN` state reconciliation, `/settings/cbms` UI, `COMPLIANCE_CHECKLIST.md` update, `IRD_APPROVAL_GUIDE.md`, `CBMS_INTEGRATION.md`.
- **5D — Cloud Storage, Scheduled Jobs, CI & Restore Drill:** Dual `@vercel/blob` / local adapter (`src/lib/media-storage.ts`), private tenant document route, authenticated idempotent `/api/jobs/maintenance` + `vercel.json` schedule, `.github/workflows/ci.yml`, verified local `pg_restore` drill, operational documentation suite.
- **5E — Tests, GitHub Push & Vercel Setup:** `phase5-production.test.ts`, full quality gates (`typecheck`, `lint`, `test:unit`, `test:integration`, isolated `pnpm build`), secret scan & push to `roshansth10/DX-Ledger`, Vercel project & free Blob store provisioning, secret env var generation (no paid charges).
- **5F — Live Cloud Database & Production Deploy (after Neon attach):** Apply migrations to Neon, bootstrap Platform Admin with mandatory MFA, verify live HTTPS production, final delivery report.
