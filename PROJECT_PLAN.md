# DX Ledger — Project Plan

**Product:** DX Ledger — Billing & Business Management Software  
**Developer:** DX Creative Studio (`dxcreativestudio.com`)  
**Target Market:** Nepalese businesses (universal core billing + optional industry extensions)  
**Initial Vertical:** Venue & Banquet Management (party palaces, wedding venues, banquet halls)  
**Status:** Pre-implementation specification (awaiting Phase 1 sign-off)  
**Workspace:** `c:\Users\TSB\OneDrive\Desktop\DX- Ledger`  
**Local Environment Verified:** Node.js `v24.13.0`, npm `11.18.0`, pnpm `11.1.2`, Git `2.53.0`, PostgreSQL `18` running on `localhost:5432` (Docker not installed locally; `docker-compose.yml` will still be provided for portable/CI setups).

---

## 1. Product Vision & Modular Structure

DX Ledger is a multi-tenant, commercially deployable SaaS billing and business management platform designed for Nepal. Rather than building bespoke software for every client, DX Creative Studio operates a single modular codebase with tenant-level feature flags:

| Module Key | Name | Scope | Delivery Stage |
| --- | --- | --- | --- |
| `core_billing` | Universal Billing System | Invoicing, customers, quotations, payments, expenses, vendors, PAN/VAT billing, credit/debit notes, financial reports, users, audit logs | Always enabled (Phase 1–2) |
| `venue_banquet` | Venue & Banquet Management | Halls & branches, booking calendar (BS/AD), CRM inquiries, versioned menus & packages, BEOs, event settlement, contribution margin | First industry extension (Phase 3) |
| `public_venue_site` | Public Venue Portal | Public hall showcase, package estimator, privacy-safe availability lookup, CRM inquiry intake | Optional add-on for venue tenants (Phase 4) |
| `retail_pos` | Retail & Wholesale | Inventory, POS, suppliers, stock transfers | Future extension slot |
| `hotel_resort` | Hotel & Resort | Reservations, rooms, folio & guest billing | Future extension slot |
| `service_pro` | Service Businesses | Retainers, project milestones, time-based service invoicing | Future extension slot |

Core billing must operate completely independently of `venue_banquet`. Tenants without `venue_banquet` enabled must never see venue navigation, routes, or API responses (`403`/`404` enforced server-side).

---

## 2. Commercial Packaging Reference (Proposed)

> Note: These are proposed starting packages for DX Creative Studio, not verified market rates.

| Package | Scope | Proposed Starting Price |
| --- | --- | --- |
| Business website | Public marketing / venue site | NPR 15,000–25,000 |
| Basic billing software | `core_billing` only | NPR 20,000–30,000 |
| Venue management + billing | `core_billing` + `venue_banquet` | NPR 40,000–65,000 |
| Advanced venue system + website | `core_billing` + `venue_banquet` + `public_venue_site` | NPR 65,000–100,000 |
| Annual software maintenance | Updates, support, compliance updates | NPR 12,000–25,000 |
| Hosting & database infrastructure | Managed cloud / VPS + backups | Separately quoted |

---

## 3. Five-Phase Implementation Roadmap

### Phase 1 — Foundation, Auth, Multi-Tenancy & App Shell
**Goal:** Establish a production-grade architectural spine, database isolation, authentication, design system, and working live dashboard before implementing billing mutations.

Deliverables:
- Project scaffold: Next.js App Router (TypeScript strict), Tailwind CSS, customized shadcn/ui + Radix primitives, `lucide-react`, ESLint, Prettier, Vitest, Playwright.
- Database layer: Drizzle ORM + raw SQL migrations targeting local PostgreSQL 18 (plus `docker-compose.yml` running `postgres:17-alpine` for portable/CI setups). Separate roles: `dx_migrator` (DDL) and `dx_app_user` (`NOBYPASSRLS`, least-privilege DML).
- Multi-tenancy & RLS: `tenants`, `tenant_branches`, `tenant_modules`, `tenant_memberships`, `fiscal_years`, `tax_rates`, composite `(tenant_id, id)` FKs, `withTenantTx(ctx, fn)` wrapper setting `SET LOCAL app.current_tenant_id`.
- Authentication & RBAC: Database-backed opaque sessions (Argon2id hashing, SHA-256 stored token hashes, HTTP-only Secure `SameSite=Lax` cookies, instant session revocation, login throttling, optional TOTP MFA). Server-enforced roles: `OWNER`, `MANAGER`, `CASHIER`, `KITCHEN_EVENT_STAFF`.
- Platform Admin Portal (`/platform-admin`): Separate DX Creative Studio admin role for tenant provisioning, module toggles, subscriptions, and account status. Zero implicit read access to tenant financial tables; explicit time-bounded `support_access_grants` approved by tenant Owner with full audit logging.
- Nepal Localization Utilities: Deterministic BS/AD converter (`2000–2100 BS`, `Asia/Kathmandu`), Shrawan 1 fiscal year calculation & rollover helper, Nepali lakh/crore amount-in-words converter, integer paisa arithmetic helpers.
- Design System & Shell: Light and dark theme tokens matching [DESIGN_SYSTEM.md](file:///c:/Users/TSB/OneDrive/Desktop/DX-%20Ledger/DESIGN_SYSTEM.md) and `design-references/new-invoice.jpg`, collapsible `232px` sidebar with dynamic module gating, `56px` top bar (breadcrumbs, business switcher, FY selector, notifications, user profile), responsive tablet drawer, owner mobile layout.
- Live Dashboard (`/`): Real DB-backed KPIs (today's revenue, monthly invoiced sales, outstanding balances, collected payments, expenses, recent transactions, upcoming due dates, sales trends via Recharts, quick create invoice action). Conditional venue KPI block for venue-enabled tenants only.
- Demo Seed Script:
  - **Everest Banquets** (`core_billing` + `venue_banquet` enabled) — 2+ halls, fictional Nepalese customers, FY 2083/84 records, packages, bookings, `DEMO`-marked invoices, payments, vendors, expenses, and demo users for each role.
  - **Himalaya Advisory Services** (`core_billing` only, `venue_banquet` disabled) — verifies universal billing isolation and disabled-module gating.

**Phase 1 Exit Gate:** Migrations apply cleanly on a fresh DB; RLS isolation integration tests pass; lint, typecheck, and `next build` pass; login/RBAC/module-gating work end-to-end; Dashboard and shell visually inspected in browser at desktop (`1440×900`) and mobile (`390×844`).

---

### Phase 2 — Universal Billing, Payments, Expenses & Reports
**Goal:** Ship a complete, immutable, transaction-safe core billing engine usable independently by any Nepalese business.

Deliverables:
- Customer directory with PAN/VAT details, billing address, credit terms, customer statements, and aging/outstanding tracking.
- Product & service catalogue with tax classification (`TAXABLE_13`, `EXEMPT`, `NON_VAT`), default unit, and rate (integer paisa).
- Quotations & estimates with status flow (`DRAFT → SENT → ACCEPTED → CONVERTED_TO_INVOICE / EXPIRED / CANCELLED`).
- Invoice Editor (matching `design-references/new-invoice.jpg`): 2-column layout, customer search, dual BS/AD invoice date picker, invoice type (`TAX_INVOICE`, `PAN_BILL`, `ABBREVIATED`), optional booking link (only when `venue_banquet` enabled), drag-reorderable line items, per-item tax classification, sticky financial summary panel, linked advance payments, Nepali lakh/crore amount-in-words, keyboard shortcuts (`Alt+N`, `Ctrl+S`, `Ctrl+Enter`, `/`).
- Compliance-Gated Issuance Engine:
  - Drafts never consume official sequential invoice numbers.
  - Official issuance executes inside a DB transaction using `FOR UPDATE` row lock on `document_sequences` keyed by `(tenant_id, fiscal_year_id, series_code)` + `idempotency_keys`.
  - Unverified / demo tenants issue clearly watermarked `DEMO` documents (`compliance_mode = 'DEMO'`).
  - PostgreSQL `BEFORE UPDATE OR DELETE` immutability triggers block edits/deletes on finalized `invoices`, `invoice_items`, `credit_notes`, and `debit_notes`.
  - Separate `document_print_logs` table tracks original issuance vs copy/reprint requests (`ORIGINAL`, `COPY OF ORIGINAL (n)`).
- Credit Notes & Debit Notes referencing the original invoice with mandatory reason and audit trail.
- Payments & Accounting Controls:
  - Payment methods: Cash, Bank Transfer, Fonepay/QR, eSewa, Khalti, Card, Cheque (recording only — no implied live wallet API integration).
  - Separate ledgers: `RECEIVABLE_PAYMENT`, `CUSTOMER_ADVANCE`, `SECURITY_DEPOSIT` (refundable), `REFUND`.
  - Split/partial payments, atomic `payment_allocations` preventing over-allocation or double counting, cheque clearing & bounce workflow, idempotency protection.
  - Daybook sessions: opening cash, cash received, cash expenses, expected closing, actual closing, variance, staff closing approval.
- Vendors & Expenses: Vendor directory, payable balances, due dates, payment recording, categorized expenses (food, flowers, decoration, gas/fuel, freelance workers, event staff, sound/lighting, utilities, other) with optional event linkage.
- Statutory & Financial Reports:
  - Sales Register (*Bikri Khata*), Purchase Register (*Kharid Khata*), Credit Note / Sales Return Register, Taxable vs Exempt summaries, Annex 13 readiness report.
  - Reconciled A/R aging, payment collections summary, expense summary.
  - Exports: CSV, Excel (`.xlsx`), server-generated PDF.
- Printing & PDF Generation: Server-generated A4 PDF invoices (Tax/PAN/Demo) and 80mm thermal receipt layouts + print CSS views.

**Phase 2 Exit Gate:** Calculation fixtures A–D pass (including the Section 15 NPR 510,000 → 445,000 fixture and the VAT-already-charged-on-advance fixture); concurrent invoice numbering test passes; immutability trigger rejects direct SQL `UPDATE`/`DELETE`; reprint labeling verified; A4 and 80mm print layouts inspected; lint/typecheck/build/tests green.

---

### Phase 3 — Venue & Banquet Management Module
**Goal:** Deliver the complete specialized party-palace & banquet management module behind the `venue_banquet` tenant feature flag.

Deliverables:
- Branches & Halls management: multiple branches, min/max capacity, base hall rental, per-plate pricing, AC/generator charges, parking info, facilities, custom availability blocks.
- Unified Booking Calendar (`venue_reservations`):
  - BS and AD calendar modes; Day, Week, and Month views.
  - Morning, Day, Evening, Full-Day, and custom start/end time slots.
  - PostgreSQL `EXCLUDE USING gist` constraint rejecting overlapping `CONFIRMED`, `TENTATIVE_HOLD`, and `MAINTENANCE_BLOCK` reservations for the same `(tenant_id, hall_id)`. Full-day bookings automatically conflict with overlapping individual shifts.
  - Configurable tentative hold expiry job releasing expired holds.
  - Optional configurable auspicious *lagan* date annotations.
- CRM & Inquiry Pipeline: `INQUIRY → SITE_VISIT → QUOTATION → ADVANCE_RECEIVED → CONFIRMED → COMPLETED / CANCELLED`, inquiry sources, assigned staff, follow-up reminders, interaction notes, quotation history, conversion tracking.
- Menu & Package Builder: Silver, Gold, Platinum, and custom packages; veg/non-veg sections (starters, main course, desserts, beverages, live counters); per-plate and fixed pricing; minimum guest count; versioned package prices (`venue_package_versions`); extras catalogue (decoration, photography, DJ, stage, lighting, bridal room, outdoor, overtime); instant quote calculator, PDF quotation export, and explicit user-action WhatsApp share link.
- Banquet Event Order (BEO): Printable kitchen & event execution sheet (event name/date, hall, schedule, guaranteed + buffer guests, confirmed menu, decoration, service timings, manager, notes). **Server-side DTO stripping guarantees `KITCHEN_EVENT_STAFF` never receive revenue, cost, or margin fields.**
- Final Event Settlement: Confirmed vs actual headcount, additional plates, overtime, extra beverages, damage charges, additional services, approved discounts; generates appropriate billing/adjustment document per configured tax-point policy.
- Event Profitability (Contribution Margin): Recognized event revenue minus direct food, decoration, staffing, sound/lighting, and other direct costs. Explicitly labeled **Event Contribution Margin** (never "Net Profit" unless overhead/indirect costs are incorporated).

**Phase 3 Exit Gate:** Concurrent overlapping booking race test passes (only 1 succeeds); full-day vs shift overlap rejected at DB level; expired hold release verified; Kitchen staff cannot read margins via UI or API; disabled-module tenant gets `403`/`404` on all `/api/venue/*` and `/venue/*` routes; desktop/tablet/mobile calendar checked.

---

### Phase 4 — Public Venue Website
**Goal:** Ship a clean, multi-tenant public showcase website (`/v/[tenantSlug]`) for demo/venue tenants.

Deliverables:
- Public pages: Homepage, About, Hall listings & capacity, Menu packages, Gallery, Availability lookup, Contact & Inquiry form.
- Interactive estimator: date, shift, guest count, package & extras → estimated range.
- Privacy-safe availability endpoint: returns only slot status (`AVAILABLE`, `HELD`, `BOOKED`, `BLOCKED`) — **zero customer, event name, or financial data exposed.**
- Inquiry intake: writes directly into the tenant's `venue_inquiries` CRM table with rate limiting and spam protection. **Never auto-confirms bookings.**
- Uses clearly fictional demo data and original/authorized assets for **Everest Banquets**.

**Phase 4 Exit Gate:** Public API payload audited for zero PII leakage; inquiry submission creates CRM record inside correct tenant; estimator matches backend package math; responsive mobile/desktop browser check green.

---

### Phase 5 — Compliance Readiness, CBMS Adapter, Security Hardening & Verification
**Goal:** Complete operational reliability, compliance readiness adapter, backup/restore verification, and full automated test coverage.

Deliverables:
- Compliance readiness review against [COMPLIANCE_CHECKLIST.md](file:///c:/Users/TSB/OneDrive/Desktop/DX-%20Ledger/COMPLIANCE_CHECKLIST.md).
- CBMS Integration Adapter (disabled by default): server-side AES-256-GCM encrypted credentials, transactional `cbms_outbox`, retry with exponential backoff, deduplication, redacted response logging, reconciliation UI, manual recovery workflow.
- Offline detection & safe draft recovery banner (explicitly blocking offline official invoice issuance or payment finalization).
- Automated backup & recovery scripts (`scripts/backup.ps1` / `scripts/backup.sh` with encryption, retention policy, and verified `pg_restore` drill).
- Health check (`/api/health`) and structured error logging with secret redaction.
- Full execution of all 20 mandatory scenarios in [TEST_PLAN.md](file:///c:/Users/TSB/OneDrive/Desktop/DX-%20Ledger/TEST_PLAN.md).
- Deployment runbook (`DEPLOYMENT.md`) + finalized list of outstanding regulatory verification tasks.

**Phase 5 Exit Gate:** All 20 mandatory tests pass; backup restore drill succeeds on a clean DB; CBMS outbox retry/dedupe verified against mock server; security headers & tenant isolation audit pass; production build clean.

---

## 4. Open Decisions Requiring Confirmation Before Phase 1

1. **ORM Choice:** Confirm **Drizzle ORM + raw SQL migrations** (recommended for native PostgreSQL `EXCLUDE USING gist`, RLS policies, triggers, and `BigInt` paisa handling) vs Prisma ORM.
2. **Local PostgreSQL 18 Connection:** Confirm database connection credentials/strategy for local `postgresql-x64-18` on `localhost:5432` (creating `dx_ledger`, `dx_ledger_test`, `dx_migrator`, and `dx_app_user`).
3. **Authentication Pattern:** Confirm **custom DB-backed opaque sessions** (Argon2id + SHA-256 token hash + TOTP MFA) vs Auth.js v5 with database adapter.
4. **Compliance Defaults:** Confirm initial `compliance_mode = 'DEMO'` on all seeded tenants and `FY 2083/84` as the default active fiscal year.
5. **Venue Calendar UI Reference:** Note that both uploaded reference images were identical (`new-invoice.jpg`). If you have the **Venue Calendar** draft image, please share it before Phase 3 UI work begins.
6. **Future Tax-Point Legal Advice:** Confirm whether DX Creative Studio wants taxable advance handling modeled as a configurable per-tenant policy (`TAX_AT_INVOICE` vs `TAX_AT_ADVANCE_RECEIPT`) pending formal Nepalese CA sign-off.
