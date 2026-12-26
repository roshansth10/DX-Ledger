# DX Ledger — System Architecture

**Product:** DX Ledger by DX Creative Studio  
**Architecture Style:** Modular Monolith (Multi-Tenant SaaS)  
**Primary Runtime:** Node.js `24.x` / Next.js App Router (TypeScript strict)  
**Database:** PostgreSQL `18` (local) / PostgreSQL `17-alpine` (Docker Compose & CI)

---

## 1. Architectural Overview

DX Ledger is built as a **strictly layered modular monolith**. A single deployable Next.js application serves the authenticated ERP workspace, the DX Creative Studio platform-admin console, and optional public venue websites, while enforcing clean domain boundaries inside `src/modules/`.

```mermaid
flowchart TB
  subgraph Clients["Clients"]
    Web["Workspace UI (Desktop / Tablet / Mobile)"]
    Admin["Platform Admin UI (/platform-admin)"]
    Public["Public Venue Site (/v/[tenantSlug])"]
  end

  subgraph App["Next.js App Router (Node.js Runtime)"]
    MW["Middleware / Auth & CSRF Guards"]
    Routes["App Pages & API Route Handlers"]
    Gate["requireRole() + requireModule()"]
    Services["Domain Services (src/modules/*)"]
    Tx["withTenantTx() (SET LOCAL app.current_tenant_id)"]
    Jobs["Background Jobs (CBMS Outbox, Hold Expiry, Backups)"]
  end

  subgraph DB["PostgreSQL (dx_app_user, NOBYPASSRLS)"]
    RLS["Row-Level Security + Composite Tenant FKs"]
    Imm["Immutability & Append-Only Triggers"]
    Gist["GiST Exclusion Constraint (Bookings)"]
  end

  Web --> MW
  Admin --> MW
  Public --> MW
  MW --> Routes --> Gate --> Services --> Tx --> DB
  Jobs --> Tx
```

### Key Architectural Principles
1. **Database as the final authority:** Tenant isolation, booking non-overlap, invoice immutability, sequential numbering, and payment allocation invariants are all enforced at the PostgreSQL layer—never solely in frontend code or application memory.
2. **Server-derived security context:** `tenant_id`, `user_id`, `role`, and enabled `modules` are always resolved on the server from the verified session and `tenant_memberships` table. Client-supplied tenant identifiers are never trusted.
3. **Zero floating-point money:** Every monetary column is stored as integer **paisa** (`BIGINT`, where `1 NPR = 100 paisa`). Server calculations use `BigInt` arithmetic with explicit `ROUND_HALF_UP`.
4. **Module isolation:** `core_billing` has zero runtime imports from `venue_banquet`. Venue routes and APIs pass through `requireModule(ctx, 'venue_banquet')`.
5. **Local storage is never authoritative:** Browser storage may only cache non-sensitive UI preferences (theme, collapsed sidebar) and clearly labeled unsaved draft recovery when offline.

---

## 2. Technology Stack & Decisions

| Layer | Choice | Rationale |
| --- | --- | --- |
| Framework | Next.js (App Router, TypeScript `strict: true`) | Unified SSR, Server Actions/Route Handlers, strong typing, mature ecosystem |
| UI & Styling | React, Tailwind CSS, customized shadcn/ui + Radix primitives, `lucide-react` | Full visual control for compact enterprise density matching [DESIGN_SYSTEM.md](file:///c:/Users/TSB/OneDrive/Desktop/DX-%20Ledger/DESIGN_SYSTEM.md) |
| Database | PostgreSQL `18` (local), `postgres:17-alpine` (`docker-compose.yml`) | Supports `btree_gist` exclusion constraints, RLS, transactional DDL, `BIGINT`, triggers |
| ORM & Migrations | **Drizzle ORM** + raw SQL migrations (`drizzle-kit`) | First-class support for raw PostgreSQL constraints (`EXCLUDE USING gist`), triggers, RLS policies, and `BigInt` without fighting Prisma schema limitations (Prisma remains an alternative if explicitly requested) |
| Authentication | **Database-backed opaque sessions** + `@node-rs/argon2` + TOTP MFA | Instant revocation, zero JWT staleness for role/module changes, simple auditability, CSRF-safe HTTP-only cookies |
| Validation | Zod (server-side DTO validation + React Hook Form resolver) | Single source of truth for request schemas and client forms |
| Data Grids & State | TanStack Table + TanStack Query (where interactive client refetch is needed) | Sortable/filterable financial tables with server pagination |
| Charts | Recharts | Lightweight, clean operational trend charts without visual clutter |
| PDF & Print | **`pdfkit`** (server-side A4, 80mm thermal & landscape report PDFs) + **`exceljs`** (`.xlsx` exports) + formula-safe CSV | Deterministic server-generated documents without React-PDF bundling issues; clearly stamped `DEMO — NOT A VALID TAX INVOICE` |
| Testing | Vitest (unit + real-DB integration) + Playwright (E2E + responsive visual) | Fast feedback for math/concurrency invariants and full browser verification |

---

## 3. Multi-Tenant Isolation & Security Model

### 3.1 Request Context (`AuthContext`)
Every authenticated API route handler and Server Action begins by constructing a verified context:
```ts
export interface AuthContext {
  userId: string;
  sessionId: string;
  isPlatformAdmin: boolean;
  tenantId: string;
  branchId: string | null;
  role: 'OWNER' | 'MANAGER' | 'CASHIER' | 'KITCHEN_EVENT_STAFF';
  enabledModules: ReadonlySet<ModuleKey>;
  supportGrantId: string | null; // non-null only during audited support session
}
```

### 3.2 Three-Layer Tenant Isolation
1. **Application Layer:** `requireSession()` verifies the SHA-256 hash of the session cookie against `user_sessions` (checking expiry and `revoked_at IS NULL`) and verifies active `tenant_memberships`.
2. **Transaction Wrapper (`withTenantTx`):** Every tenant DB query runs inside a transaction that sets transaction-local session variables:
   ```sql
   SELECT set_config('app.current_tenant_id', $1, true);
   SELECT set_config('app.current_user_id', $2, true);
   ```
   Using `is_local = true` prevents tenant leakage across pooled connections.
3. **Database Layer:**
   - Dedicated runtime DB role `dx_app_user` created with `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`.
   - PostgreSQL Row-Level Security (`ENABLE ROW LEVEL SECURITY` + `NO FORCE ROW LEVEL SECURITY` per migration `0003_rls_owner_backup_compat.sql` so table owner `dx_migrator` can run `pg_dump` backups cleanly while runtime role `dx_app_user` with `NOBYPASSRLS` remains strictly fail-closed) comparing `tenant_id = current_setting('app.current_tenant_id', true)::uuid`.
   - Composite foreign keys `(tenant_id, target_id)` on all child relationships so cross-tenant links are physically impossible even if a query skips application checks.

### 3.3 Module Gating
- `tenant_modules` stores per-tenant flags (`core_billing`, `venue_banquet`, `public_venue_site`).
- Navigation groups render conditionally from `ctx.enabledModules`.
- Every venue route layout and `/api/venue/**` handler executes `requireModule(ctx, 'venue_banquet')`, returning `403 Forbidden` (API) or `404 Not Found` (page) when disabled.

### 3.4 Platform Admin Isolation & Audited Support Access
DX Creative Studio operates a separate `/platform-admin` console for users with `is_platform_admin = true`.
- Platform admins can manage tenants, subscriptions, module flags, account status, and system health metrics.
- **No silent backdoor:** Platform admins do **not** have implicit access to tenant financial tables (`invoices`, `payments`, `customers`, `expenses`).
- Accessing a tenant's workspace for troubleshooting requires an explicit `support_access_grants` record initiated/approved by that tenant's `OWNER`, with mandatory `reason`, `expires_at` (max 24 hours), `scope` (`READ_ONLY` by default), and every viewed/mutated action logged in `audit_logs` with `support_grant_id`.

---

## 4. Financial Precision, Tax Point & Immutability

### 4.1 Integer Paisa Arithmetic
- Storage: `BIGINT` paisa (`1 NPR = 100 paisa`). Example: `NPR 510,000.00` = `51000000n`.
- Domain module `src/lib/money.ts` performs all arithmetic using `BigInt` (`add`, `sub`, `mulBps`, `applyRatePaisa`, `roundHalfUp`, `formatNpr`).
- Quantities that may be fractional (e.g., `1.5` hours) are stored as scaled integers (`NUMERIC(12,3)` or milli-units `BIGINT`) and converted explicitly before multiplication.
- Discount policy: Documented deterministic order — line-level discount → invoice-level eligible discount (allocated proportionally across taxable vs exempt lines when mixed, rounding remainder to largest line) → VAT calculated per tax class using effective-dated `tax_rates`.

### 4.2 Tax-Point Modeling (Separate from Payment Collection)
Per Nepal's VAT Act, time of supply can be triggered by delivery, invoice issuance, **or advance payment** depending on the transaction. Therefore DX Ledger models three distinct concepts:
- `payments.ledger_type`: `RECEIVABLE_PAYMENT` | `CUSTOMER_ADVANCE` | `SECURITY_DEPOSIT` | `REFUND`
- `invoices.tax_point_mode`: `FULL_AT_INVOICE` | `VAT_ON_ADVANCE_ALREADY_ACCOUNTED` | `EXEMPT` | `PAN_NON_VAT`
- `tenant_tax_settings.advance_tax_policy`: configurable per tenant (`NON_TAXABLE_DEPOSIT` vs `TAX_INVOICE_ON_ADVANCE`) pending CA legal confirmation.

When an advance already carried a VAT tax invoice, the final settlement invoice explicitly credits the previously taxed advance value and VAT component so **VAT is never double-charged**.

### 4.3 Strict Immutability & Separate Operational Tables
Finalized documents (`status = 'ISSUED'` on `invoices`, `credit_notes`, `debit_notes`) are **never updated or deleted**—even by privileged application code:
- PostgreSQL `BEFORE UPDATE OR DELETE` trigger rejects any modification to finalized document rows and their line items.
- Operational state that changes after issuance is stored exclusively in separate append-only / child tables:
  - Payment status / balance due → derived from `invoices.grand_total_paisa` minus `SUM(payment_allocations.allocated_paisa)` (plus adjustments).
  - Reprints → appended to `document_print_logs` (`copy_number`, `label`, `requested_by`, `requested_at`, `client_ip`).
  - CBMS submission state → tracked in `cbms_outbox`.
- Corrections require issuing an authorized `credit_notes` or `debit_notes` record referencing `original_invoice_id` with a mandatory `reason`.

### 4.4 Transaction-Safe Sequential Numbering & Idempotency
Official invoice issuance runs inside a single PostgreSQL transaction:
1. Check `idempotency_keys (tenant_id, key)`; if already completed, return the stored response (no duplicate invoice).
2. Acquire row lock: `SELECT next_number FROM document_sequences WHERE tenant_id = $1 AND fiscal_year_id = $2 AND series_code = $3 FOR UPDATE`.
3. Format official number (e.g., `INV-2083/84-000142` or `DEMO-2083/84-000142` when `compliance_mode = 'DEMO'`).
4. Insert/finalize invoice row with `UNIQUE (tenant_id, fiscal_year_id, series_code, sequence_number)`.
5. Increment `document_sequences.next_number`.
6. Enqueue `cbms_outbox` row (if applicable) and append `audit_logs` row.
7. Store response in `idempotency_keys` and commit.

Any failure rolls back the entire transaction—leaving **no gaps and no orphan records**.

---

## 5. Nepal Localization (`Asia/Kathmandu`)

- **Timezone:** All business-day boundaries, Shrawan 1 fiscal year cutovers, tentative hold expiries, and daybook sessions evaluate in `Asia/Kathmandu` (`UTC+05:45`). Timestamps in PostgreSQL are always `TIMESTAMPTZ` (UTC).
- **BS/AD Conversion (`src/lib/nepali-date.ts`):** Pure TypeScript deterministic lookup table covering BS `2000–2100` (all month day counts validated against official *Patro* boundaries). Zero dependency on browser locale quirks.
- **Fiscal Year Rollover:** Nepal FY begins on **Shrawan 1** (BS month `04`, day `01`) and ends on the last day of **Ashadh** (BS month `03`). Helper `getFiscalYearForInstant(instant)` maps any UTC timestamp to its `Asia/Kathmandu` BS date and fiscal year code (e.g., `2083/84`).
- **Nepali Amount in Words (`src/lib/amount-in-words.ts`):** Formats integer paisa using `Arab / Crore / Lakh / Thousand / Hundred` + `Paisa` (e.g., `Five Lakh Sixty-Five Thousand Rupees Only`).

---

## 6. CBMS Integration Adapter (Disabled by Default)

```mermaid
flowchart LR
  Issue["Issue Invoice TX"] --> Outbox["cbms_outbox (PENDING)"]
  Outbox --> Worker["Sync Worker / Cron"]
  Worker --> Gate{"compliance_mode == IRD_LIVE\n& cbms_enabled == true?"}
  Gate -- No --> Hold["Skip / Stay DISABLED_DEMO"]
  Gate -- Yes --> Creds["Decrypt AES-256-GCM creds"]
  Creds --> API["IRD CBMS Endpoint"]
  API -- 2xx --> Synced["Mark SYNCED + Redacted Log"]
  API -- Error/Timeout --> Retry["Exponential Backoff (max N) -> FAILED"]
  Retry --> Recon["Reconciliation UI & Manual Retry"]
```

- Credentials encrypted server-side using `AES-256-GCM` with key from environment/KMS (`CBMS_ENCRYPTION_KEY`), never returned to the browser.
- Deduplication via `idempotency_hash` per `(invoice_id, document_type)`.
- Response bodies redacted of auth headers/secrets before saving to `cbms_outbox.last_response_redacted`.
- **Hard-disabled gate:** Live submission cannot activate unless `COMPLIANCE_IRD_LISTING_APPROVED=true` (environment guard) **and** tenant `compliance_mode = 'IRD_LIVE'` **and** explicit Owner sign-off.

---

## 7. Security, Observability & Reliability

- **Authentication:** `@node-rs/argon2` (Argon2id), CSPRNG 32-byte session token (stored SHA-256 hashed), HTTP-only, `SameSite=Lax`, `Secure` in production, idle + absolute expiry, per-IP and per-email login throttling (`login_attempts`), optional TOTP MFA (encrypted secret + recovery codes).
- **CSRF & Headers:** Origin/Referer check on all state-changing requests (`POST/PUT/PATCH/DELETE`), strict `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, HSTS in production.
- **Audit Logging:** `audit_logs` is append-only (PG trigger blocks `UPDATE`/`DELETE`). Secret scrubber strips `password`, `token`, `secret`, `authorization`, `cookie`, and `totp` fields before persistence.
- **Offline Handling:** Client listener monitors connectivity (`navigator.onLine` + heartbeat to `/api/health`). When offline, a persistent top banner disables `Review & issue`, `Record payment`, and booking confirmation actions, while permitting safe local draft autosave marked clearly as *Not synced*.
- **Backups & Recovery:** Daily encrypted `pg_dump` (custom format `-Fc` piped through `age` or `openssl enc -aes-256-cbc`), retention policy (`30 daily / 12 monthly / 6+ years statutory archive` pending legal confirmation), and automated monthly `pg_restore` drill into an isolated verification DB.
- **Health Checks:** `GET /api/health` (liveness + DB ping + migration version check, zero sensitive details).

---

## 8. Phase 3 Venue & Banquet Architecture

The `venue_banquet` module extends DX Ledger as a strictly gated vertical without duplicating Phase 2 billing, customer, quotation, payment, or expense ledgers.

### Domain Services (`src/modules/venue/` + `src/modules/core/notifications.ts`)
- **`availability.ts`:** Computes `Asia/Kathmandu` event and buffer intervals (`buildEventIntervals`), resolves tenant/branch shift configs (`resolveShiftTimesTx`), expires stale tentative holds transactionally (`expireStaleHoldsTx`), checks multi-hall conflicts (`checkHallsConflictTx`), and manages optional Lagan date annotations.
- **`halls.ts`:** CRUD for halls and configurable branch shift timings, with booking-linked archive guards.
- **`bookings.ts`:** Calendar, list, and detail queries; atomic single- and multi-hall `createReservation`; server-enforced status state machine; atomic `rescheduleBooking`; reason-required cancellation; payment milestones; `redactBookingForKitchen()`; PostgreSQL `23P01` (exclusion violation) and `40P01` (deadlock detected during concurrent GiST inserts) both mapped to HTTP `409 Conflict`.
- **`inquiries.ts`:** Lead/CRM pipeline (`INQUIRY` → `SITE_VISIT` → `QUOTED` → `NEGOTIATION` → `CONFIRMED` / `LOST`) with normalized-phone duplicate customer warnings (never auto-merging unrelated customers).
- **`menus-packages.ts`:** Menu items catalogue, versioned packages (preserving historical booking snapshots), and add-ons backed directly by Phase 2 `catalog_items` (`pricing_method`, `is_venue_addon`). Internal food costs are stripped for unauthorized roles.
- **`beos.ts`:** Versioned Banquet Event Orders (BEOs) and department-specific A4 `pdfkit` PDFs (Kitchen, Decoration, Floor Service, Event Management) with zero financial fields.
- **`settlement.ts`:** Final Event Settlement delta calculation (actual vs guaranteed headcount, extra plates, overtime, generator, beverages, damages, additional services, approved discounts) with idempotent finalization that generates a **DEMO draft invoice for the unbilled delta only**, never mutating previously issued invoices.
- **`profitability.ts`:** Shared-cost split allocations (`venue_expense_allocations`) validated server-side and Event Contribution Margin reporting (issued revenue adjusted for credit/debit notes excluding output VAT minus direct costs). Refundable security deposits, unallocated advances, and indirect overhead are excluded; values are never labeled Net Profit.
- **`overview.ts`:** Live Venue Dashboard KPIs keeping projected booking value, issued sales, collected payments, and refundable deposits clearly separated.
- **`public-projections.ts`:** Phase 4-ready PII-free internal projections (public hall availability checker, package estimator, unconfirmed inquiry intake).
- **`src/modules/core/notifications.ts`:** Database-backed in-app notifications (`in_app_notifications`, `notification_preferences`) surfaced in the top bar bell dropdown (no automated external SMS/WhatsApp/email dispatch).

### API Routes (23 routes)
- 22 routes under `/api/venue/**`: `overview`, `halls`, `halls/[id]`, `shifts`, `lagan-dates`, `calendar`, `bookings`, `bookings/[id]`, `bookings/[id]/status`, `bookings/[id]/reschedule`, `inquiries`, `inquiries/[id]`, `menu-items`, `packages`, `packages/[id]/versions`, `addons`, `beos`, `beos/[id]/approve`, `beos/[id]/pdf`, `settlements/[reservationId]`, `profitability`, `expense-allocations`.
- 1 route at `/api/notifications`.
- Every `/api/venue/**` route enforces `requireModule(ctx, 'venue_banquet')` (`403` when disabled; `404` on `/venue/*` App Router pages), CSRF origin validation, and role-based access control.

### Server-Side `KITCHEN_EVENT_STAFF` Redaction
- `KITCHEN_EVENT_STAFF` receives only Calendar, Bookings & Events, and Event Orders in navigation.
- Booking detail APIs pass through `redactBookingForKitchen()` so financial totals, advances, invoices, security deposits, and payment histories are never returned on the wire.
- `/api/venue/profitability` and `/api/venue/packages` return `403 Forbidden` for `KITCHEN_EVENT_STAFF`.
- BEO PDFs contain strictly operational data (menus, guest counts, timings, setup notes) and zero pricing or margin columns.

---

## 9. Phase 4 Public Venue Website Architecture

Phase 4 adds a reusable, multi-tenant hospitality website under `src/app/(public)/v/[tenantSlug]/` connected directly to DX Ledger's existing availability engine, integer-paisa pricing rules, CRM pipeline, and notification center—with zero duplicated billing or booking tables.

### Key Components
- **Strict Layout & Theme Isolation:** `src/app/(public)/v/[tenantSlug]/layout.tsx` + `public-venue.css` define a scoped editorial hospitality design system (Ivory `#F8F5EF`, Deep Forest `#1D3029`, Muted Gold `#AA8B55`, Charcoal `#292724`, Warm Sand `#E9DFD0`; `Cormorant Garamond` + `Manrope`) completely separated from DX Ledger's admin sidebar and dashboard UI.
- **Hardened Public Projection Service (`src/modules/venue/public-projections.ts`):**
  - Resolves tenants strictly by slug via `resolvePublishedVenueBySlug()` (requires `ACTIVE` tenant + `venue_banquet` AND `public_venue_site` enabled + `PUBLISHED` status, or authorized Owner/Manager draft preview).
  - Executes anonymous queries via `withPublicTenantTx()` running as restricted `dx_app_user` (`NOBYPASSRLS`).
  - Checks both `venue_hall_allocations` and `venue_reservations` (including setup/cleanup buffers), caps query dates to a configurable future window, expires stale tentative holds transactionally, and returns only `AVAILABLE`/`UNAVAILABLE` without leaking customer names, booking codes, hold states, or maintenance reasons.
  - Server-authoritative `calculatePublicEstimate()` computes `BigInt` paisa totals, enforces `minGuests`, ignores client-supplied prices, rejects unpublished/cross-tenant IDs, and discloses 13% VAT clearly.
  - `submitPublicVenueInquiry()` enforces honeypot, Zod validation, HTML tag stripping, phone normalization, and idempotency-key deduplication; creates a `WEBSITE` lead in `venue_inquiries` (`stage = 'INQUIRY'`) plus an `URGENT` `in_app_notifications` entry, and never creates confirmed bookings, invoices, or payments.
- **Public API Routes (8 routes under `/api/public/v/[tenantSlug]/`):** `site`, `halls`, `packages`, `gallery`, `availability` (rate-limited), `estimate` (rate-limited), `inquiries` (rate-limited + honeypot + idempotency), `media/[assetId]` (`nosniff`).
- **Admin Website Management (`/venue/website` + 4 API routes):** Draft/published split (`venue_websites`), visibility toggles for halls/packages/add-ons, gallery CRUD, and magic-byte-validated media upload (`src/lib/media-storage.ts`, local dev adapter swapping to S3/R2 in Phase 5). Gated strictly to `OWNER` and `MANAGER` via `venue:website_manage`.
- **Persistent Rate Limiting (`src/lib/rate-limit.ts`):** Windowed SHA-256 hashed counters persisted in PostgreSQL (`public_rate_limits`).
- **Motion & Accessibility (`src/components/public-venue/motion-provider.tsx`):** `gsap` + `ScrollTrigger` + desktop-only `lenis` smooth scrolling with automatic `prefers-reduced-motion: reduce` opt-out.
- **SEO Safety:** `robots.ts` disallows internal admin routes; `sitemap.ts` excludes unpublished, `noindex`, and `DEMO` showcase venues.

---

## 10. Directory Structure Blueprint

```text
dx-ledger/
├── design-references/              # UI reference images (new-invoice.jpg)
├── drizzle/                        # Generated + raw SQL migrations (RLS, triggers, GiST)
├── scripts/                        # Seed, backup, restore-drill, maintenance scripts
├── src/
│   ├── app/
│   │   ├── (auth)/                 # Login, MFA challenge
│   │   ├── (app)/                  # Authenticated workspace shell
│   │   │   ├── page.tsx            # Overview dashboard
│   │   │   ├── invoices/           # List, /new editor, /[id] view & print
│   │   │   ├── quotations/
│   │   │   ├── customers/
│   │   │   ├── payments/           # Receipts, advances, deposits, daybook
│   │   │   ├── expenses/
│   │   │   ├── vendors/
│   │   │   ├── reports/            # Registers, Annex 13, exports
│   │   │   ├── venue/              # Gated by requireModule('venue_banquet')
│   │   │   │   ├── overview/       # Live Venue KPIs & quick actions
│   │   │   │   ├── calendar/       # BS/AD Day/Week/Month multi-hall calendar
│   │   │   │   ├── inquiries/      # CRM pipeline (Kanban & List)
│   │   │   │   ├── bookings/       # Bookings list, 5-step wizard & /[id] 10-tab workspace
│   │   │   │   ├── halls/          # Halls, capacities, buffers & shift configs
│   │   │   │   ├── packages/       # Menu items & versioned Silver/Gold/Platinum packages
│   │   │   │   ├── addons/         # Extra services backed by catalog_items
│   │   │   │   ├── event-orders/   # Versioned BEOs + department A4 PDFs (zero financials)
│   │   │   │   ├── settlement/     # Final Event Settlement delta workflow
│   │   │   │   └── profitability/  # Direct cost allocation & Event Contribution Margin
│   │   │   └── settings/           # Users, audit logs, backup status, business config
│   │   ├── (platform)/platform-admin/
│   │   ├── (public)/v/[tenantSlug]/ # Isolated public hospitality website (home, about, halls, packages, gallery, availability, estimator, inquire, contact, privacy, terms)
│   │   └── api/                    # Route handlers (/api/health, /api/invoices, /api/venue/*, /api/public/v/[tenantSlug]/*, /api/notifications, ...)
│   ├── components/
│   │   ├── ui/                     # Customized shadcn/ui primitives
│   │   ├── layout/                 # Sidebar, top bar, breadcrumbs, theme toggle, offline banner
│   │   └── shared/                 # DataTable, BS/AD DatePicker, MoneyCell, StatusBadge
│   ├── db/
│   │   ├── index.ts                # Pool, drizzle client, withTenantTx()
│   │   ├── schema/                 # Drizzle table definitions by domain
│   │   └── seed.ts                 # Everest Banquets + Himalaya Advisory demo seed
│   ├── lib/
│   │   ├── auth/                   # Sessions, Argon2id, TOTP, RBAC, module gates
│   │   ├── money.ts                # BigInt paisa arithmetic & formatting
│   │   ├── nepali-date.ts          # BS/AD conversion & Shrawan 1 fiscal year engine
│   │   ├── amount-in-words.ts      # Nepali Lakh/Crore words converter
│   │   ├── crypto.ts               # AES-256-GCM credential encryption
│   │   └── audit.ts                # Redacted append-only audit logger
│   └── modules/
│       ├── core/                   # Dashboard, settings, audit, users
│       ├── billing/                # Customers, catalog, quotes, invoices, payments, expenses, reports, cbms
│       ├── venue/                  # Halls, reservations, CRM, packages, BEO, settlements, profitability
│       ├── platform/               # Tenant provisioning, module flags, support grants
│       └── public/                 # Privacy-safe availability & inquiry intake
├── tests/
│   ├── unit/                       # Money, tax, BS/AD, amount-in-words
│   ├── integration/                # Real PG RLS, concurrency, immutability, GiST overlap
│   └── e2e/                        # Playwright desktop/tablet/mobile flows
├── docker-compose.yml              # Portable Postgres 17 + optional app container
├── PROJECT_PLAN.md
├── ARCHITECTURE.md
├── DATABASE_SCHEMA.md
├── DESIGN_SYSTEM.md
├── COMPLIANCE_CHECKLIST.md
└── TEST_PLAN.md
```
