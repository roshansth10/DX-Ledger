# DX Ledger — Database Schema Specification

**Engine:** PostgreSQL `16–18` (verified locally on PostgreSQL `18`, port `5432`)  
**Required Extensions:** `pgcrypto`, `btree_gist`  
**Monetary Standard:** Integer **paisa** (`BIGINT`, `1 NPR = 100 paisa`) — zero `FLOAT` / `REAL` / `DOUBLE PRECISION` columns anywhere in financial tables.  
**Timestamps:** Always `TIMESTAMPTZ` (stored in UTC; interpreted in `Asia/Kathmandu` at application/query boundaries).  
**Tenant Isolation:** Every tenant-owned table includes `tenant_id UUID NOT NULL`, `UNIQUE (tenant_id, id)` for composite foreign keys, and **fail-closed PostgreSQL Row-Level Security (RLS)** (`ENABLE ROW LEVEL SECURITY`, `NO FORCE` per migration `0003_rls_owner_backup_compat.sql` so `dx_migrator` can run `pg_dump` backups while runtime role `dx_app_user` with `NOBYPASSRLS` stays strictly isolated).

> **Applied Migrations (`0001`–`0007`):**
> - `0001_phase1_schema.sql` — Platform, auth, multi-tenant core, fiscal years, sequences, customers, invoices, payments, expenses, venue tables.
> - `0002_rls_and_triggers.sql` — Invoice immutability triggers, append-only `audit_logs`, fail-closed RLS, least-privilege grants to `dx_app_user`.
> - `0003_rls_owner_backup_compat.sql` — Switches `FORCE ROW LEVEL SECURITY` → `NO FORCE` while keeping `ENABLE ROW LEVEL SECURITY` active for `dx_app_user`, enabling clean `pg_dump` backups.
> - `0004_phase2_billing.sql` — Additive Phase 2 tables: `catalog_items`, `document_print_logs`, `quotations`, `quotation_items`, `credit_notes`, `credit_note_items`, `debit_notes`, `debit_note_items`, `vendors`, `purchases`, `purchase_items`, `vendor_payments`, `expense_categories`, `daybook_sessions`, plus extended invoice/customer/payment/expense columns.
> - `0005_phase2_rls_and_triggers.sql` — Immutability triggers on `credit_notes`/`debit_notes` and items, append-only `document_print_logs` (with `UPDATE`/`DELETE` revoked from `dx_app_user`), row-locked `check_payment_allocation_limit()` trigger on `payment_allocations`, fail-closed RLS and grants on all Phase 2 tables.
> - `0006_phase3_venue.sql` — Additive Phase 3 extensions (`venue_halls`, `venue_reservations` with `blocked_range TSTZRANGE` & upgraded GiST exclusion constraint, `venue_inquiries`, `catalog_items`, `quotations`) and 13 new tables: `venue_shift_configs`, `venue_hall_allocations`, `venue_booking_history`, `venue_payment_milestones`, `venue_lagan_dates`, `venue_menu_items`, `venue_packages`, `venue_package_versions`, `venue_beos`, `venue_settlements`, `venue_expense_allocations`, `in_app_notifications`, `notification_preferences`.
> - `0007_phase3_rls_and_triggers.sql` — Append-only trigger on `venue_booking_history` (`UPDATE`/`DELETE` revoked from `dx_app_user`), fail-closed RLS (`ENABLE ROW LEVEL SECURITY` + `NO FORCE`) and least-privilege grants to `dx_app_user` on all 13 Phase 3 tables.
> - `0008_phase4_public_website.sql` — Additive Phase 4 tables (`venue_websites`, `venue_gallery_items`, `venue_media_assets`, `public_rate_limits`) plus public visibility and inquiry metadata columns on `venue_halls`, `venue_packages`, `venue_package_versions`, `catalog_items`, and `venue_inquiries`.
> - `0009_phase4_rls_and_grants.sql` — Fail-closed RLS (`ENABLE ROW LEVEL SECURITY` + `NO FORCE`) on `venue_websites`, `venue_gallery_items`, and `venue_media_assets`, plus least-privilege grants to `dx_app_user` (including `public_rate_limits`).

---

## 1. Entity Relationship Overview

```mermaid
erDiagram
  TENANTS ||--o{ TENANT_BRANCHES : has
  TENANTS ||--o{ TENANT_MODULES : enables
  TENANTS ||--o{ TENANT_MEMBERSHIPS : employs
  USERS ||--o{ TENANT_MEMBERSHIPS : joins
  TENANTS ||--o{ FISCAL_YEARS : tracks
  TENANTS ||--o{ CUSTOMERS : owns
  TENANTS ||--o{ INVOICES : issues
  CUSTOMERS ||--o{ INVOICES : billed_to
  INVOICES ||--o{ INVOICE_ITEMS : contains
  INVOICES ||--o{ CREDIT_NOTES : adjusted_by
  INVOICES ||--o{ DOCUMENT_PRINT_LOGS : reprinted_in
  INVOICES ||--o{ CBMS_OUTBOX : synced_via
  CUSTOMERS ||--o{ PAYMENTS : pays
  PAYMENTS ||--o{ PAYMENT_ALLOCATIONS : allocates
  INVOICES ||--o{ PAYMENT_ALLOCATIONS : settled_by
  TENANTS ||--o{ VENDORS : buys_from
  TENANTS ||--o{ EXPENSES : records
  TENANTS ||--o{ VENUE_HALLS : operates
  VENUE_HALLS ||--o{ VENUE_RESERVATIONS : books
  VENUE_RESERVATIONS ||--o| VENUE_BEOS : executes
  VENUE_RESERVATIONS ||--o{ EXPENSES : incurs_direct_cost
  VENUE_RESERVATIONS ||--o{ INVOICES : billed_for
  VENUE_PACKAGES ||--o{ VENUE_PACKAGE_VERSIONS : versions
```

---

## 2. Platform, Identity & Configuration Tables

### `users`
Global user accounts (can belong to multiple tenants via `tenant_memberships`).
- `id UUID PK DEFAULT gen_random_uuid()`
- `email TEXT NOT NULL UNIQUE` (normalized lowercase)
- `full_name TEXT NOT NULL`
- `password_hash TEXT NOT NULL` (Argon2id)
- `is_platform_admin BOOLEAN NOT NULL DEFAULT FALSE`
- `is_active BOOLEAN NOT NULL DEFAULT TRUE`
- `last_login_at TIMESTAMPTZ`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`

### `user_sessions`
Opaque server-side sessions (token never stored raw).
- `id UUID PK`
- `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`
- `active_tenant_id UUID REFERENCES tenants(id)`
- `token_hash CHAR(64) NOT NULL UNIQUE` (SHA-256 hex)
- `ip_address INET`, `user_agent TEXT`
- `mfa_verified_at TIMESTAMPTZ`
- `expires_at TIMESTAMPTZ NOT NULL`, `revoked_at TIMESTAMPTZ`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`

### `user_mfa_totp`
- `user_id UUID PK REFERENCES users(id) ON DELETE CASCADE`
- `secret_encrypted BYTEA NOT NULL` (AES-256-GCM)
- `recovery_codes_hashes JSONB NOT NULL` (Argon2id/SHA-256 hashes)
- `enabled_at TIMESTAMPTZ`

### `login_attempts`
Throttling table indexed by `(identifier, attempted_at DESC)` and `(ip_address, attempted_at DESC)`.
- `id BIGSERIAL PK`, `identifier TEXT NOT NULL`, `ip_address INET`, `succeeded BOOLEAN NOT NULL`, `attempted_at TIMESTAMPTZ NOT NULL DEFAULT now()`

### `tenants`
- `id UUID PK DEFAULT gen_random_uuid()`
- `slug TEXT NOT NULL UNIQUE` (used for `/v/[tenantSlug]`)
- `legal_name TEXT NOT NULL`, `display_name TEXT NOT NULL`
- `logo_url TEXT`
- `pan_number TEXT`, `vat_registered BOOLEAN NOT NULL DEFAULT FALSE`
- `address TEXT`, `phone TEXT`, `email TEXT`, `website TEXT`
- `compliance_mode TEXT NOT NULL DEFAULT 'DEMO' CHECK (compliance_mode IN ('DEMO','INTERNAL','IRD_LIVE'))`
- `advance_tax_policy TEXT NOT NULL DEFAULT 'NON_TAXABLE_DEPOSIT' CHECK (advance_tax_policy IN ('NON_TAXABLE_DEPOSIT','TAX_INVOICE_ON_ADVANCE'))`
- `subscription_plan TEXT NOT NULL DEFAULT 'TRIAL'`
- `status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','SUSPENDED','ARCHIVED'))`
- `retention_years INT NOT NULL DEFAULT 6 CHECK (retention_years >= 6)`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`

### `tenant_branches` *(RLS)*
- `id UUID PK`, `tenant_id UUID NOT NULL REFERENCES tenants(id)`
- `code TEXT NOT NULL`, `name TEXT NOT NULL`, `address TEXT`, `phone TEXT`, `is_default BOOLEAN NOT NULL DEFAULT FALSE`, `is_active BOOLEAN NOT NULL DEFAULT TRUE`
- `UNIQUE (tenant_id, id)`, `UNIQUE (tenant_id, code)`

### `tenant_modules` *(RLS)*
- `tenant_id UUID NOT NULL REFERENCES tenants(id)`
- `module_key TEXT NOT NULL CHECK (module_key IN ('core_billing','venue_banquet','public_venue_site','retail_pos','hotel_resort','service_pro'))`
- `is_enabled BOOLEAN NOT NULL DEFAULT FALSE`
- `enabled_at TIMESTAMPTZ`, `config JSONB NOT NULL DEFAULT '{}'::jsonb`
- `PRIMARY KEY (tenant_id, module_key)`

### `tenant_memberships` *(RLS)*
- `id UUID PK`, `tenant_id UUID NOT NULL REFERENCES tenants(id)`
- `user_id UUID NOT NULL REFERENCES users(id)`
- `branch_id UUID` (composite FK `(tenant_id, branch_id)` → `tenant_branches`)
- `role TEXT NOT NULL CHECK (role IN ('OWNER','MANAGER','CASHIER','KITCHEN_EVENT_STAFF'))`
- `is_active BOOLEAN NOT NULL DEFAULT TRUE`
- `UNIQUE (tenant_id, user_id)`, `UNIQUE (tenant_id, id)`

### `support_access_grants` *(Audited Platform Admin Access)*
- `id UUID PK`, `tenant_id UUID NOT NULL REFERENCES tenants(id)`
- `platform_admin_user_id UUID NOT NULL REFERENCES users(id)`
- `approved_by_user_id UUID NOT NULL REFERENCES users(id)` (must be tenant `OWNER`)
- `scope TEXT NOT NULL DEFAULT 'READ_ONLY' CHECK (scope IN ('READ_ONLY','DIAGNOSTIC'))`
- `reason TEXT NOT NULL`
- `expires_at TIMESTAMPTZ NOT NULL`, `revoked_at TIMESTAMPTZ`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`

### `fiscal_years` *(RLS)*
- `id UUID PK`, `tenant_id UUID NOT NULL REFERENCES tenants(id)`
- `code TEXT NOT NULL` (e.g., `'2083/84'`)
- `bs_start_date CHAR(10) NOT NULL` (`'2083-04-01'`), `bs_end_date CHAR(10) NOT NULL` (`'2084-03-31'`/`'32'`)
- `ad_start_at TIMESTAMPTZ NOT NULL` (Shrawan 1 00:00 `Asia/Kathmandu`)
- `ad_end_at TIMESTAMPTZ NOT NULL` (exclusive start of next FY)
- `is_active BOOLEAN NOT NULL DEFAULT FALSE`, `is_closed BOOLEAN NOT NULL DEFAULT FALSE`
- `UNIQUE (tenant_id, id)`, `UNIQUE (tenant_id, code)`

### `tax_rates` *(RLS, Effective-Dated)*
- `id UUID PK`, `tenant_id UUID NOT NULL REFERENCES tenants(id)`
- `code TEXT NOT NULL` (`'VAT_13'`, `'EXEMPT'`, `'NON_VAT'`)
- `name TEXT NOT NULL`, `rate_bps INT NOT NULL CHECK (rate_bps BETWEEN 0 AND 10000)` (`1300` = 13.00%)
- `effective_from DATE NOT NULL`, `effective_to DATE`
- `UNIQUE (tenant_id, id)`

---

## 3. Audit, Reliability & Compliance Tables

### `audit_logs` *(RLS, Append-Only)*
- `id BIGSERIAL PK`, `tenant_id UUID` (nullable only for platform-level events)
- `actor_user_id UUID REFERENCES users(id)`
- `support_grant_id UUID REFERENCES support_access_grants(id)`
- `action TEXT NOT NULL` (e.g., `'INVOICE_ISSUED'`, `'INVOICE_REPRINTED'`, `'ROLE_CHANGED'`, `'BOOKING_CONFIRMED'`, `'PAYMENT_BOUNCED'`)
- `entity_type TEXT NOT NULL`, `entity_id TEXT NOT NULL`
- `metadata JSONB NOT NULL DEFAULT '{}'::jsonb` (secret-redacted before insert)
- `ip_address INET`, `user_agent TEXT`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`

### `idempotency_keys` *(RLS)*
- `tenant_id UUID NOT NULL`, `key TEXT NOT NULL`, `endpoint TEXT NOT NULL`
- `request_hash CHAR(64) NOT NULL`, `status_code INT`, `response_body JSONB`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `expires_at TIMESTAMPTZ NOT NULL`
- `PRIMARY KEY (tenant_id, key)`

### `document_sequences` *(RLS, Row-Locked on Issue)*
- `tenant_id UUID NOT NULL`, `fiscal_year_id UUID NOT NULL`, `series_code TEXT NOT NULL` (e.g., `'INV'`, `'DEMO'`, `'CN'`, `'DN'`, `'RCT'`, `'QT'`, `'BK'`)
- `prefix TEXT NOT NULL`, `next_number BIGINT NOT NULL DEFAULT 1 CHECK (next_number >= 1)`
- `padding INT NOT NULL DEFAULT 6`
- `PRIMARY KEY (tenant_id, fiscal_year_id, series_code)`

### `document_print_logs` *(RLS, Append-Only)*
- `id BIGSERIAL PK`, `tenant_id UUID NOT NULL`
- `document_type TEXT NOT NULL CHECK (document_type IN ('INVOICE','CREDIT_NOTE','DEBIT_NOTE','RECEIPT','BEO','QUOTATION'))`
- `document_id UUID NOT NULL`
- `copy_number INT NOT NULL` (`1` = ORIGINAL, `2+` = COPY OF ORIGINAL (n-1))
- `copy_label TEXT NOT NULL`
- `format TEXT NOT NULL CHECK (format IN ('A4','THERMAL_80MM'))`
- `requested_by UUID NOT NULL REFERENCES users(id)`
- `ip_address INET`, `requested_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `UNIQUE (tenant_id, document_type, document_id, copy_number)`

### `cbms_configurations` *(RLS)*
- `tenant_id UUID PK REFERENCES tenants(id)`
- `is_enabled BOOLEAN NOT NULL DEFAULT FALSE`
- `endpoint_url TEXT`, `username_encrypted BYTEA`, `password_encrypted BYTEA`, `seller_pan TEXT`
- `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`

### `cbms_outbox` *(RLS)*
- `id UUID PK`, `tenant_id UUID NOT NULL`
- `document_type TEXT NOT NULL`, `document_id UUID NOT NULL`
- `dedupe_key CHAR(64) NOT NULL`
- `payload_json JSONB NOT NULL` (strictly required CBMS fields only)
- `status TEXT NOT NULL CHECK (status IN ('DISABLED_DEMO','PENDING','RETRYING','SYNCED','FAILED'))`
- `attempt_count INT NOT NULL DEFAULT 0`, `next_retry_at TIMESTAMPTZ`
- `last_http_status INT`, `last_response_redacted TEXT`, `last_error TEXT`
- `synced_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `UNIQUE (tenant_id, dedupe_key)`

---

## 4. Universal Billing Tables

### `customers` *(RLS)*
- `id UUID PK`, `tenant_id UUID NOT NULL`, `UNIQUE (tenant_id, id)`
- `code TEXT`, `name TEXT NOT NULL`, `customer_type TEXT NOT NULL DEFAULT 'INDIVIDUAL' CHECK (customer_type IN ('INDIVIDUAL','BUSINESS'))`
- `pan_vat_number TEXT`, `phone TEXT`, `email TEXT`, `address TEXT`
- `credit_limit_paisa BIGINT NOT NULL DEFAULT 0`, `default_payment_terms_days INT NOT NULL DEFAULT 15`
- `notes TEXT`, `is_active BOOLEAN NOT NULL DEFAULT TRUE`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`

### `catalog_items` *(RLS)*
- `id UUID PK`, `tenant_id UUID NOT NULL`, `UNIQUE (tenant_id, id)`
- `sku TEXT`, `name TEXT NOT NULL`, `description TEXT`, `item_type TEXT NOT NULL CHECK (item_type IN ('SERVICE','PRODUCT','PACKAGE','ADDON'))`
- `unit TEXT NOT NULL DEFAULT 'Unit'`, `default_rate_paisa BIGINT NOT NULL CHECK (default_rate_paisa >= 0)`
- `tax_class TEXT NOT NULL CHECK (tax_class IN ('TAXABLE_13','EXEMPT','NON_VAT'))`
- `is_active BOOLEAN NOT NULL DEFAULT TRUE`

### `quotations` & `quotation_items` *(RLS)*
- Mirrors invoice structure without official numbering or immutability locks.
- `status`: `DRAFT | SENT | ACCEPTED | CONVERTED | EXPIRED | CANCELLED`.
- `converted_invoice_id UUID`, `linked_reservation_id UUID` (nullable).

### `invoices` *(RLS, Immutable Once `ISSUED`)*
- `id UUID PK`, `tenant_id UUID NOT NULL`, `branch_id UUID NOT NULL`, `fiscal_year_id UUID NOT NULL`, `customer_id UUID NOT NULL`
- `UNIQUE (tenant_id, id)`
- `status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','ISSUED'))`
- `compliance_mode TEXT NOT NULL CHECK (compliance_mode IN ('DEMO','INTERNAL','IRD_LIVE'))`
- `invoice_type TEXT NOT NULL CHECK (invoice_type IN ('TAX_INVOICE','PAN_BILL','ABBREVIATED'))`
- `tax_point_mode TEXT NOT NULL CHECK (tax_point_mode IN ('FULL_AT_INVOICE','VAT_ON_ADVANCE_ALREADY_ACCOUNTED','EXEMPT','PAN_NON_VAT'))`
- `series_code TEXT`, `sequence_number BIGINT`, `invoice_number TEXT` *(all `NULL` on `DRAFT`; `NOT NULL` on `ISSUED`)*
- `invoice_date_bs CHAR(10) NOT NULL`, `invoice_date_ad DATE NOT NULL`, `due_date_ad DATE`
- `payment_terms TEXT`, `notes TEXT`
- `reservation_id UUID` (nullable, soft reference validated by `venue_banquet` when enabled)
- `subtotal_paisa BIGINT NOT NULL`, `discount_paisa BIGINT NOT NULL DEFAULT 0`
- `taxable_paisa BIGINT NOT NULL`, `exempt_paisa BIGINT NOT NULL DEFAULT 0`
- `vat_paisa BIGINT NOT NULL DEFAULT 0`, `prior_taxed_advance_vat_paisa BIGINT NOT NULL DEFAULT 0`
- `grand_total_paisa BIGINT NOT NULL`
- `amount_in_words TEXT NOT NULL`
- `buyer_snapshot JSONB NOT NULL` (frozen name, PAN/VAT, address at issuance)
- `seller_snapshot JSONB NOT NULL` (frozen legal name, PAN/VAT, address at issuance)
- `issued_at TIMESTAMPTZ`, `issued_by UUID REFERENCES users(id)`
- `created_by UUID NOT NULL REFERENCES users(id)`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `CHECK (status = 'DRAFT' OR (invoice_number IS NOT NULL AND issued_at IS NOT NULL AND issued_by IS NOT NULL))`
- `UNIQUE (tenant_id, fiscal_year_id, series_code, sequence_number)`

> **Note:** Payment status (`UNPAID`, `PARTIAL`, `PAID`) and balance due are **always computed dynamically** from `invoices.grand_total_paisa`, `credit_notes`, `debit_notes`, and `payment_allocations`—never written back to the immutable `invoices` row.

### `invoice_items` *(RLS, Immutable Once Parent `ISSUED`)*
- `id UUID PK`, `tenant_id UUID NOT NULL`, `invoice_id UUID NOT NULL`
- `sort_order INT NOT NULL`, `catalog_item_id UUID`
- `title TEXT NOT NULL`, `description TEXT`, `unit TEXT NOT NULL`
- `quantity_milli BIGINT NOT NULL CHECK (quantity_milli > 0)` (`1000` = `1.000`)
- `rate_paisa BIGINT NOT NULL CHECK (rate_paisa >= 0)`
- `line_discount_paisa BIGINT NOT NULL DEFAULT 0`
- `allocated_invoice_discount_paisa BIGINT NOT NULL DEFAULT 0`
- `tax_class TEXT NOT NULL CHECK (tax_class IN ('TAXABLE_13','EXEMPT','NON_VAT'))`
- `tax_rate_bps INT NOT NULL`
- `line_subtotal_paisa BIGINT NOT NULL`, `line_taxable_paisa BIGINT NOT NULL`, `line_vat_paisa BIGINT NOT NULL`, `line_total_paisa BIGINT NOT NULL`

### `credit_notes`, `credit_note_items`, `debit_notes`, `debit_note_items` *(RLS, Immutable Once `ISSUED`)*
- Reference `original_invoice_id UUID NOT NULL` (composite FK `(tenant_id, original_invoice_id)`).
- Mandatory `reason TEXT NOT NULL`.
- Dedicated sequence series (`CN`, `DN`).

---

## 5. Payments, Advances, Security Deposits & Daybook

### `payments` *(RLS)*
- `id UUID PK`, `tenant_id UUID NOT NULL`, `branch_id UUID NOT NULL`, `fiscal_year_id UUID NOT NULL`, `customer_id UUID NOT NULL`
- `receipt_number TEXT NOT NULL`, `UNIQUE (tenant_id, receipt_number)`, `UNIQUE (tenant_id, id)`
- `ledger_type TEXT NOT NULL CHECK (ledger_type IN ('RECEIVABLE_PAYMENT','CUSTOMER_ADVANCE','SECURITY_DEPOSIT','REFUND'))`
- `method TEXT NOT NULL CHECK (method IN ('CASH','BANK_TRANSFER','FONEPAY_QR','ESEWA','KHALTI','CARD','CHEQUE'))`
- `amount_paisa BIGINT NOT NULL CHECK (amount_paisa > 0)`
- `payment_date_bs CHAR(10) NOT NULL`, `payment_date_ad DATE NOT NULL`
- `reference_no TEXT`, `bank_name TEXT`, `cheque_no TEXT`, `cheque_date DATE`
- `cheque_status TEXT CHECK (cheque_status IN ('PENDING','CLEARED','BOUNCED'))`
- `reservation_id UUID` (nullable link to venue booking)
- `idempotency_key TEXT`, `UNIQUE (tenant_id, idempotency_key)`
- `notes TEXT`, `recorded_by UUID NOT NULL REFERENCES users(id)`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`

### `payment_allocations` *(RLS)*
Separates receipt recording from invoice settlement so advances and deposits are never double-counted.
- `id UUID PK`, `tenant_id UUID NOT NULL`
- `payment_id UUID NOT NULL`, `invoice_id UUID NOT NULL`
- `allocated_paisa BIGINT NOT NULL CHECK (allocated_paisa > 0)`
- `allocated_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `allocated_by UUID NOT NULL REFERENCES users(id)`
- `reversed_at TIMESTAMPTZ`, `reversal_reason TEXT`
- Application + trigger guard ensures `SUM(allocated_paisa WHERE reversed_at IS NULL) <= payment.amount_paisa` and only non-bounced, non-deposit payments may settle receivable invoices (deposits require explicit conversion).

### `daybook_sessions` *(RLS)*
- `id UUID PK`, `tenant_id UUID NOT NULL`, `branch_id UUID NOT NULL`
- `business_date_bs CHAR(10) NOT NULL`, `business_date_ad DATE NOT NULL`
- `opening_cash_paisa BIGINT NOT NULL`, `cash_received_paisa BIGINT NOT NULL DEFAULT 0`, `cash_expenses_paisa BIGINT NOT NULL DEFAULT 0`
- `expected_closing_paisa BIGINT NOT NULL`, `actual_closing_paisa BIGINT`, `variance_paisa BIGINT`
- `status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','CLOSED','APPROVED'))`
- `closed_by UUID`, `approved_by UUID`, `closed_at TIMESTAMPTZ`, `approved_at TIMESTAMPTZ`, `notes TEXT`
- `UNIQUE (tenant_id, branch_id, business_date_ad)`

---

## 6. Vendors & Expenses

### `vendors` *(RLS)*
- `id UUID PK`, `tenant_id UUID NOT NULL`, `UNIQUE (tenant_id, id)`
- `name TEXT NOT NULL`, `category TEXT`, `pan_vat_number TEXT`, `phone TEXT`, `email TEXT`, `address TEXT`, `is_active BOOLEAN NOT NULL DEFAULT TRUE`

### `expenses` *(RLS)*
- `id UUID PK`, `tenant_id UUID NOT NULL`, `branch_id UUID NOT NULL`, `fiscal_year_id UUID NOT NULL`
- `vendor_id UUID` (composite FK), `reservation_id UUID` (nullable event-linked direct cost)
- `bill_number TEXT`, `expense_date_bs CHAR(10) NOT NULL`, `expense_date_ad DATE NOT NULL`, `due_date_ad DATE`
- `cost_category TEXT NOT NULL CHECK (cost_category IN ('FOOD','FLOWERS','DECORATION','GAS_FUEL','FREELANCE_WORKERS','EVENT_STAFF','SOUND_LIGHTING','UTILITIES','OVERHEAD','OTHER'))`
- `is_direct_event_cost BOOLEAN NOT NULL DEFAULT FALSE`
- `subtotal_paisa BIGINT NOT NULL`, `vat_paisa BIGINT NOT NULL DEFAULT 0`, `total_paisa BIGINT NOT NULL`
- `payment_method TEXT`, `notes TEXT`, `recorded_by UUID NOT NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`

### `vendor_payments` *(RLS)*
- `id UUID PK`, `tenant_id UUID NOT NULL`, `vendor_id UUID NOT NULL`, `expense_id UUID`
- `amount_paisa BIGINT NOT NULL CHECK (amount_paisa > 0)`, `method TEXT NOT NULL`, `reference_no TEXT`, `paid_at DATE NOT NULL`, `recorded_by UUID NOT NULL`

---

## 7. Venue & Banquet Module Tables (`venue_*`)

All tables below are only accessed behind `requireModule(ctx, 'venue_banquet')`.

### `venue_halls` *(RLS)*
- `id UUID PK`, `tenant_id UUID NOT NULL`, `branch_id UUID NOT NULL`, `UNIQUE (tenant_id, id)`
- `code TEXT NOT NULL`, `name TEXT NOT NULL`, `description TEXT`
- `min_capacity INT NOT NULL`, `max_capacity INT NOT NULL`
- `base_rent_paisa BIGINT NOT NULL DEFAULT 0`, `default_per_plate_paisa BIGINT NOT NULL DEFAULT 0`
- `ac_charge_paisa BIGINT NOT NULL DEFAULT 0`, `generator_charge_paisa BIGINT NOT NULL DEFAULT 0`
- `parking_info TEXT`, `facilities JSONB NOT NULL DEFAULT '[]'::jsonb`
- `image_urls JSONB NOT NULL DEFAULT '[]'::jsonb`
- `is_active BOOLEAN NOT NULL DEFAULT TRUE`, `UNIQUE (tenant_id, code)`

### `venue_reservations` *(RLS, GiST Conflict Protected)*
Unified table for event bookings **and** maintenance blocks so overlap protection is airtight across shifts and full-day bookings.
- `id UUID PK`, `tenant_id UUID NOT NULL`, `branch_id UUID NOT NULL`, `hall_id UUID NOT NULL`
- `UNIQUE (tenant_id, id)`
- `booking_code TEXT NOT NULL`, `UNIQUE (tenant_id, booking_code)`
- `customer_id UUID` (nullable only for `MAINTENANCE_BLOCK`)
- `inquiry_id UUID` (optional origin CRM lead)
- `package_version_id UUID` (pinned immutable package price snapshot)
- `event_title TEXT NOT NULL`, `event_type TEXT` (`WEDDING`, `RECEPTION`, `CORPORATE`, `ENGAGEMENT`, `BIRTHDAY`, `MAINTENANCE`, `OTHER`)
- `event_date_bs CHAR(10) NOT NULL`, `event_date_ad DATE NOT NULL`
- `shift_type TEXT NOT NULL CHECK (shift_type IN ('MORNING','DAY','EVENING','FULL_DAY','CUSTOM'))`
- `event_range TSTZRANGE NOT NULL` (half-open `[start_at, end_at)` in UTC corresponding to `Asia/Kathmandu` times)
- `status TEXT NOT NULL CHECK (status IN ('TENTATIVE_HOLD','CONFIRMED','MAINTENANCE_BLOCK','COMPLETED','CANCELLED','EXPIRED_HOLD'))`
- `hold_expires_at TIMESTAMPTZ` (required when `status = 'TENTATIVE_HOLD'`)
- `guaranteed_guests INT`, `buffer_guests INT DEFAULT 0`
- `assigned_manager_id UUID REFERENCES users(id)`
- `internal_notes TEXT`, `created_by UUID NOT NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`

### `venue_inquiries` & `venue_inquiry_notes` *(RLS)*
- Pipeline `stage`: `INQUIRY | SITE_VISIT | QUOTATION | ADVANCE_RECEIVED | CONFIRMED | COMPLETED | CANCELLED`.
- `source`: `WALK_IN | PHONE | WEBSITE | WHATSAPP | REFERRAL | SOCIAL`.
- `preferred_date_bs`, `preferred_date_ad`, `preferred_shift`, `estimated_guests`, `preferred_hall_id`, `preferred_package_id`.
- `assigned_to UUID`, `next_follow_up_at TIMESTAMPTZ`, `estimated_value_paisa BIGINT`.

### `venue_packages`, `venue_package_versions` & `venue_extras_catalog` *(RLS)*
- `venue_packages`: `id`, `tenant_id`, `code`, `tier` (`SILVER | GOLD | PLATINUM | CUSTOM`), `name`, `is_active`.
- `venue_package_versions`: immutable versioned snapshots (`version_number`, `pricing_mode` `PER_PLATE | FIXED`, `price_paisa`, `min_guests`, `menu_sections JSONB` with veg/non-veg starters, mains, desserts, beverages, live counters, `effective_from`).
- `venue_extras_catalog`: decoration, photography, DJ, stage, lighting, bridal room, outdoor, overtime (`pricing_unit`, `rate_paisa`, `tax_class`).

### `venue_beos` *(Banquet Event Orders, RLS)*
- `id UUID PK`, `tenant_id UUID NOT NULL`, `reservation_id UUID NOT NULL UNIQUE`
- `guaranteed_guests INT NOT NULL`, `buffer_guests INT NOT NULL DEFAULT 0`
- `schedule_items JSONB NOT NULL`, `menu_snapshot JSONB NOT NULL`
- `decoration_notes TEXT`, `service_timings TEXT`, `operational_notes TEXT`
- **Zero financial cost/margin columns stored here**; API DTOs for `KITCHEN_EVENT_STAFF` read strictly operational fields.

### `venue_event_settlements` *(RLS)*
- `id UUID PK`, `tenant_id UUID NOT NULL`, `reservation_id UUID NOT NULL UNIQUE`
- `confirmed_guests INT NOT NULL`, `actual_guests INT NOT NULL`, `extra_plates INT NOT NULL DEFAULT 0`
- `extra_plate_charge_paisa BIGINT NOT NULL DEFAULT 0`
- `overtime_charge_paisa BIGINT NOT NULL DEFAULT 0`, `extra_beverage_paisa BIGINT NOT NULL DEFAULT 0`
- `damage_charge_paisa BIGINT NOT NULL DEFAULT 0`, `additional_services_paisa BIGINT NOT NULL DEFAULT 0`
- `approved_discount_paisa BIGINT NOT NULL DEFAULT 0`
- `final_invoice_id UUID` (composite FK to `invoices`)
- `settled_at TIMESTAMPTZ`, `settled_by UUID`

### `venue_lagan_dates` *(RLS)*
- `id UUID PK`, `tenant_id UUID NOT NULL`
- `date_bs CHAR(10) NOT NULL`, `date_ad DATE NOT NULL`, `label TEXT NOT NULL`, `source_note TEXT`, `UNIQUE (tenant_id, date_ad)`

---

## 8. Critical PostgreSQL Constraints & Triggers (Raw SQL)

### 8.1 Booking Conflict Exclusion Constraint (`btree_gist`)
```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE venue_reservations
ADD CONSTRAINT venue_reservations_no_overlap
EXCLUDE USING gist (
  tenant_id WITH =,
  hall_id WITH =,
  event_range WITH &&
)
WHERE (status IN ('CONFIRMED', 'TENTATIVE_HOLD', 'MAINTENANCE_BLOCK'));
```
Because a `FULL_DAY` slot covers the union `[morning_start, evening_end)` of individual shifts, any overlapping `MORNING`, `DAY`, `EVENING`, `FULL_DAY`, or `CUSTOM` booking on the same hall is rejected atomically with PostgreSQL error code `23P01` (`exclusion_violation`).

### 8.2 Finalized Invoice Immutability Trigger
```sql
CREATE OR REPLACE FUNCTION prevent_finalized_document_mutation()
RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.status = 'ISSUED' THEN
    RAISE EXCEPTION 'Issued % (%) cannot be deleted', TG_TABLE_NAME, OLD.id
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'ISSUED' THEN
    RAISE EXCEPTION 'Issued % (%) is immutable; issue a credit or debit note', TG_TABLE_NAME, OLD.id
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_invoices_immutable
BEFORE UPDATE OR DELETE ON invoices
FOR EACH ROW EXECUTE FUNCTION prevent_finalized_document_mutation();
```
*(A companion trigger checks parent `invoices.status = 'ISSUED'` on `invoice_items` `INSERT`/`UPDATE`/`DELETE`, and identical triggers protect `credit_notes`, `credit_note_items`, `debit_notes`, and `debit_note_items`.)*

### 8.3 Append-Only Audit & Print Log Trigger
```sql
CREATE OR REPLACE FUNCTION prevent_append_only_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only; % is prohibited', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_logs_append_only
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

CREATE TRIGGER trg_print_logs_append_only
BEFORE UPDATE OR DELETE ON document_print_logs
FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();
```

### 8.4 Tenant RLS Policy Template
```sql
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices FORCE ROW LEVEL SECURITY;

CREATE POLICY invoices_tenant_isolation ON invoices
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
```
*(Applied identically to every tenant-owned table. `NULLIF(..., '')` guarantees an unset session variable fails closed — returning 0 rows and blocking inserts. Verified on PostgreSQL 18 that `dx_app_user` has `rolsuper=false`, `rolbypassrls=false`, `rolcreaterole=false`, `rolcreatedb=false`, owns `0` tables, and holds `0` role memberships, so `NO FORCE` keeps runtime queries strictly tenant-isolated while allowing `dx_migrator` clean `pg_dump` backups.)*

---

## 9. Phase 3 Venue & Banquet Schema Additions (`0006`–`0007`)

### Extended Existing Tables
- **`venue_halls`:** `seating_capacity`, `floating_capacity`, `min_booking_charge_paisa`, `parking_capacity`, `setup_buffer_minutes`, `cleanup_buffer_minutes`, `operational_hours`, `supported_shifts`, `photo_urls`, `archived_at`.
- **`venue_reservations`:** `blocked_range TSTZRANGE NOT NULL` (includes setup/cleanup buffers), `estimated_guests`, `actual_guests`, `package_snapshot`, `addons_snapshot`, `estimated_total_paisa`, `quotation_id`, `inquiry_id`, `customer_notes`, `cancellation_reason`, `cancelled_at`, `cancelled_by`, `rescheduled_from_range`, `settlement_status`, `settled_at`, `settlement_idempotency_key` (unique partial index per tenant), `event_timeline`, `checklist`, `team_assignments`, `updated_at`. Status check expanded with `DRAFT`, `IN_PROGRESS`; event types expanded with `BRATABANDHA`, `ANNIVERSARY`, `CONFERENCE`, `SEMINAR`.
- **`venue_inquiries`:** `customer_id`, `interested_hall_id`, `alt_dates_json`, `budget_min_paisa`, `budget_max_paisa`, `site_visit_at`, `lost_reason`, `activity_log`, `converted_quotation_id`, `converted_reservation_id`, `updated_at`. Stages expanded with `QUOTED`, `NEGOTIATION`, `LOST`.
- **`catalog_items`:** `pricing_method` (`FIXED | PER_GUEST | PER_PLATE | PER_HOUR | PER_QUANTITY | CUSTOM`), `is_venue_addon`.
- **`quotations`:** `venue_metadata`, `reservation_id`, `inquiry_id`.

### New Tables (13, all RLS-protected)
| Table | Purpose | Key Constraint / Trigger |
| --- | --- | --- |
| `venue_shift_configs` | Branch-configurable shift timings (`Asia/Kathmandu`) | `UNIQUE (tenant_id, branch_id, code)` |
| `venue_hall_allocations` | Atomic multi-hall reservation lock rows | GiST `EXCLUDE USING gist (tenant_id WITH =, hall_id WITH =, blocked_range WITH &&) WHERE (is_active = TRUE)` |
| `venue_booking_history` | Append-only booking change audit trail | `trg_venue_booking_history_append_only` (`UPDATE`/`DELETE` revoked from `dx_app_user`) |
| `venue_payment_milestones` | Scheduled % / fixed installments linked to Phase 2 payments | Composite FK `(tenant_id, reservation_id)` |
| `venue_lagan_dates` | Manually configured auspicious Lagan date markers | `UNIQUE (tenant_id, date_ad)` |
| `venue_menu_items` | Reusable menu catalogue (veg/non-veg, dietary, internal cost) | `UNIQUE (tenant_id, id)` |
| `venue_packages` | Silver / Gold / Platinum / Custom package headers | `UNIQUE (tenant_id, code)` |
| `venue_package_versions` | Versioned per-plate price & menu snapshots | `UNIQUE (tenant_id, package_id, version_no)` |
| `venue_beos` | Versioned Banquet Event Orders (zero financial columns) | `UNIQUE (tenant_id, beo_number, version_no)` |
| `venue_settlements` | Final Event Settlement delta calculation & document link | `UNIQUE (tenant_id, reservation_id)` |
| `venue_expense_allocations` | Split shared direct event costs across bookings | `UNIQUE (tenant_id, expense_id, reservation_id)` |
| `in_app_notifications` | DB-backed operational alerts & reminders | `UNIQUE (tenant_id, dedupe_key)` |
| `notification_preferences` | Per-user alert preferences | `UNIQUE (tenant_id, user_id)` |

### Upgraded Booking Conflict Exclusion Constraint (`0006`)
```sql
ALTER TABLE venue_reservations
  ADD CONSTRAINT venue_reservations_no_overlap
    EXCLUDE USING gist (
      tenant_id WITH =,
      hall_id WITH =,
      blocked_range WITH &&
    )
    WHERE (status IN ('CONFIRMED', 'TENTATIVE_HOLD', 'IN_PROGRESS', 'MAINTENANCE_BLOCK'));
```
Both `venue_reservations.blocked_range` and `venue_hall_allocations.blocked_range` include hall setup and cleanup buffers. Concurrent conflicting inserts may raise `23P01` (`exclusion_violation`) or `40P01` (`deadlock_detected`); the booking service maps both to HTTP `409 Conflict`.

---

## 10. Phase 4 Public Venue Website Schema Additions (`0008`–`0009`)

### New Tables
| Table | Purpose | RLS / Key Constraints |
| --- | --- | --- |
| `venue_websites` | Draft vs published website config, `noindex` flag, custom-domain readiness | RLS (`NO FORCE`); `UNIQUE (tenant_id)`, `UNIQUE (custom_domain)` |
| `venue_gallery_items` | Categorized public venue gallery (7 hospitality categories) | RLS (`NO FORCE`); `UNIQUE (tenant_id, id)` |
| `venue_media_assets` | Tenant-scoped uploaded media metadata (MIME, SHA-256, byte size) | RLS (`NO FORCE`); `CHECK (mime_type IN ('image/jpeg','image/png','image/webp'))`, `<= 5 MB` |
| `public_rate_limits` | Persistent PostgreSQL windowed rate-limit counters (SHA-256 hashed keys) | `PRIMARY KEY (scope, key_hash, window_start)` |

### Extended Existing Tables
- **`venue_halls`:** `is_public`, `public_slug` (partial unique per tenant), `public_summary`, `public_highlights`, `show_base_rent_public`.
- **`venue_packages` / `venue_package_versions`:** `is_public`, `public_sort_order`, `public_conditions`.
- **`catalog_items`:** `is_public_addon`, `public_description`.
- **`venue_inquiries`:** `public_reference` (partial unique per tenant), `idempotency_key` (partial unique per tenant), `selected_package_id`, `selected_package_version_id`, `selected_addons_json`, `estimate_snapshot`, `preferred_contact_method`, `privacy_accepted_at`.
