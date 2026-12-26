# DX Ledger — Phase 3 Implementation Plan: Venue & Banquet Management

**Product:** DX Ledger by DX Creative Studio  
**Module Flag:** `venue_banquet` (enabled on *Everest Banquets*; disabled on *Himalaya Advisory Services*)  
**Compliance Mode:** `DEMO` (live IRD tax billing and CBMS submission remain disabled)  
**Monetary Standard:** Integer **paisa** (`BIGINT`, `1 NPR = 100 paisa`) — zero floating-point math  
**Timezone / Calendar:** `Asia/Kathmandu` with dual BS/AD conversion

---

## 1. Existing Schema Review (Migrations `0001`–`0005`)
- **Existing Venue Tables:**
  - `venue_halls`: `id`, `tenant_id`, `branch_id`, `code`, `name`, `description`, `min_capacity`, `max_capacity`, `base_rent_paisa`, `default_per_plate_paisa`, `ac_charge_paisa`, `generator_charge_paisa`, `parking_info`, `facilities`, `is_active`, `created_at`.
  - `venue_reservations`: `id`, `tenant_id`, `branch_id`, `hall_id`, `booking_code`, `customer_id`, `event_title`, `event_type`, `event_date_bs`, `event_date_ad`, `shift_type`, `event_range (TSTZRANGE)`, `status`, `hold_expires_at`, `guaranteed_guests`, `buffer_guests`, `assigned_manager_id`, `internal_notes`, `created_by`, `created_at`, plus GiST exclusion constraint `venue_reservations_no_overlap` on `(tenant_id, hall_id, event_range)`.
  - `venue_inquiries`: basic lead fields (`stage`, `source`, `preferred_date_bs/ad`, `preferred_shift`, `estimated_guests`, `estimated_value_paisa`).
- **RLS Audit (Migration `0003`):**
  - Verified directly on PostgreSQL 18: `dx_app_user` has `rolsuper=false`, `rolbypassrls=false`, `rolcreaterole=false`, `rolcreatedb=false`, owns **`0`** public tables, and belongs to **`0`** other roles. Therefore `ENABLE ROW LEVEL SECURITY` + `NO FORCE` strictly isolates all runtime queries while allowing `dx_migrator` clean `pg_dump` backups.

## 2. Additive Database Migrations (`0006` & `0007`)
- **`0006_phase3_venue.sql`:**
  - Extends `venue_halls` (seating/floating capacity, min booking charge, parking capacity, setup/cleanup buffers, operational hours, supported shifts, photo URLs, `archived_at`).
  - Adds `venue_shift_configs` (branch-configurable shifts with overnight flag).
  - Extends `venue_reservations` (`blocked_range TSTZRANGE` including setup/cleanup buffers, expanded `status`/`event_type` checks, `estimated_guests`, `actual_guests`, immutable `package_snapshot`/`addons_snapshot`, `quotation_id`, `inquiry_id`, `customer_notes`, cancellation metadata, `settlement_status`/`settlement_idempotency_key`, `event_timeline`, `checklist`, `team_assignments`).
  - Replaces `venue_reservations_no_overlap` to guard `blocked_range` for `('CONFIRMED','TENTATIVE_HOLD','IN_PROGRESS','MAINTENANCE_BLOCK')`.
  - Adds `venue_hall_allocations` (GiST-excluded per-hall reservation rows supporting atomic single-hall & multi-hall bookings!).
  - Adds `venue_booking_history` (append-only audit trail), `venue_payment_milestones`, `venue_lagan_dates`.
  - Extends `venue_inquiries` (`QUOTED`, `NEGOTIATION`, `LOST` stages, `customer_id`, `interested_hall_id`, `alt_dates_json`, budget min/max, `site_visit_at`, `lost_reason`, `activity_log`, conversion references).
  - Adds `venue_menu_items`, `venue_packages`, `venue_package_versions`, `venue_beos`, `venue_settlements`, `venue_expense_allocations`, `in_app_notifications`, `notification_preferences`.
  - Extends `catalog_items` (`pricing_method`, `is_venue_addon`) and `quotations` (`venue_metadata`, `reservation_id`, `inquiry_id`).
- **`0007_phase3_rls_and_triggers.sql`:**
  - Enables fail-closed RLS (`ENABLE ROW LEVEL SECURITY` + `NO FORCE`) on all 13 new tables.
  - Enforces append-only trigger on `venue_booking_history` and revokes `UPDATE`/`DELETE` from `dx_app_user`.
  - Grants least-privilege DML + sequence usage to `dx_app_user`.

## 3. Booking State Machine & Availability Model
- **Statuses:** `DRAFT`, `TENTATIVE_HOLD`, `CONFIRMED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`, `EXPIRED_HOLD`, `MAINTENANCE_BLOCK`.
- **Allowed Transitions:**
  - `DRAFT → TENTATIVE_HOLD | CONFIRMED | CANCELLED`
  - `TENTATIVE_HOLD → CONFIRMED | CANCELLED | EXPIRED_HOLD`
  - `CONFIRMED → IN_PROGRESS | COMPLETED | CANCELLED`
  - `IN_PROGRESS → COMPLETED | CANCELLED`
  - `COMPLETED` / `CANCELLED` / `EXPIRED_HOLD` are terminal for hall blocking (`is_active = FALSE` in `venue_hall_allocations`).
- **Setup & Cleanup Buffers:** `blocked_range = [event_start - setup_buffer, event_end + cleanup_buffer)`.
- **Atomic Multi-Hall:** All requested halls insert into `venue_hall_allocations` inside a single DB transaction; any `23P01` exclusion violation rolls back the entire reservation and returns HTTP `409` with hall name & time window (zero other-customer PII leaked).
- **Hold Expiration:** Transactional `expireStaleHoldsTx()` runs before availability checks, bookings, and confirmations, releasing expired holds atomically inside PostgreSQL.

## 4. Financial Integration Architecture
- **Zero Duplicate Ledgers:** All booking advances, installments, refundable security deposits, and refunds record directly in Phase 2 `payments` with `reservation_id`.
- **Add-ons:** Stored inside Phase 2 `catalog_items` (`is_venue_addon = true`, `pricing_method`).
- **Quotations:** Reuses Phase 2 `quotations` + `quotation_items` with optional `venue_metadata` and single-conversion guard.
- **Final Settlement:** Computes package snapshot × `max(actual_guests, min_guarantee)` + extra plates/beverages/overtime/generator/damages/decor − approved discount, subtracts previously issued invoices (net of CN/DN), and generates **only the delta document** as a `DEMO` draft invoice/adjustment — never editing issued invoices and guarded by `settlement_idempotency_key`.
- **Event Profitability:** Strictly labeled **Event Contribution Margin** = recognized issued revenue (excluding output VAT, CN/DN adjusted) − direct event costs (from `expenses.reservation_id` or `venue_expense_allocations`, never double-counted with `purchases` or `vendor_payments`). Refundable deposits and unallocated advances never inflate revenue.

## 5. RBAC & Security Contract
- Every `/venue/*` page calls `if (!ctx.enabledModules.has('venue_banquet')) notFound()` (HTTP `404`).
- Every `/api/venue/*` route calls `requireApiModule(ctx, 'venue_banquet')` (HTTP `403`).
- **`KITCHEN_EVENT_STAFF` Redaction:** Enforced server-side via `redactBookingForKitchen()` and dedicated BEO projections — strips selling prices, internal food costs, advances, balances, revenue, vendor payments, and margins from all API responses and PDFs.

## 6. Milestones
- **3A:** Migrations `0006`/`0007`, halls & shifts CRUD, GiST overlap protection, booking calendar (Day/Week/Month/Mobile Agenda, BS/AD, Lagan annotations), tentative holds & maintenance blocks, Phase 3 idempotent seed.
- **3B:** CRM Inquiry pipeline (Kanban/List), duplicate phone warning, menu catalogue, versioned Silver/Gold/Platinum packages, add-ons (`catalog_items`), venue quotation builder & PDF.
- **3C:** 5-step booking wizard, payment milestones, Phase 2 advance integration, atomic reschedule & cancellation, 10-tab Event Workspace.
- **3D:** Versioned department BEOs (A4 PDFs, zero financials), Final Event Settlement delta engine & idempotent finalization.
- **3E:** Split-expense allocations, Event Profitability report, Venue Overview dashboard, DB-backed in-app notifications, Phase 4 public projections, full Playwright QA & production build.

## 7. Compliance Assumptions
- `advance_tax_policy` defaults to `NON_TAXABLE_DEPOSIT` in `DEMO` mode (configurable per tenant pending Nepalese CA sign-off on VAT time of supply for banquet advances).
- `venue_lagan_dates` holds manually configured/demo auspicious dates — never invented as authoritative astrological truth.
- All quotation PDFs state `QUOTATION / ESTIMATE — NOT A TAX INVOICE`; all invoices stay `DEMO — NOT A VALID TAX INVOICE`.
