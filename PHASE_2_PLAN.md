# DX Ledger — Phase 2 Plan: Universal Billing & Financial Management

**Status:** Approved to begin (Milestone 2A)  
**Compliance Mode:** Strictly `DEMO` (`COMPLIANCE_IRD_LISTING_APPROVED=false`) — live IRD tax billing and CBMS transmission remain disabled.  
**Database Engine:** PostgreSQL `18` (`dx_ledger` & `dx_ledger_test`, least-privilege `dx_app_user` with `NOBYPASSRLS`)  
**Monetary Standard:** Integer **paisa** (`BIGINT`, `1 NPR = 100 paisa`) — zero floating-point arithmetic.

---

## 1. Existing Phase 1 Functionality Review

Verified intact before Phase 2 changes:
- **Migrations applied (never modified):** `drizzle/0001_phase1_schema.sql`, `drizzle/0002_rls_and_triggers.sql`.
- **Core tables:** `users`, `user_sessions`, `user_mfa_totp`, `login_attempts`, `tenants`, `tenant_branches`, `tenant_modules`, `tenant_memberships`, `support_access_grants`, `fiscal_years`, `tax_rates`, `audit_logs`, `idempotency_keys`, `document_sequences`, `customers`, `invoices`, `invoice_items`, `payments`, `payment_allocations`, `expenses`, `venue_halls`, `venue_reservations`, `venue_inquiries`.
- **Security layers:** Forced fail-closed RLS on financial tables (no platform-admin bypass), composite tenant FKs, immutability triggers on issued `invoices` & `invoice_items`, append-only `audit_logs`, opaque SHA-256 hashed DB sessions, Argon2id, optional TOTP MFA, CSRF origin validation, login throttling.
- **Localization & math:** `src/lib/money.ts` (`BigInt` paisa, South Asian/International formatting, Fixtures A–D), `src/lib/nepali-date.ts` (BS/AD `2000–2099`, Shrawan 1 rollover in `Asia/Kathmandu`), `src/lib/amount-in-words.ts` (Arab/Crore/Lakh words).
- **UI Shell:** Light/dark theme, collapsible sidebar with conditional `venue_banquet` gating, business workspace switcher, live DB-backed dashboard, Settings, Platform Admin console.
- **Pre-Phase-2 Backup:** `backups/pre-phase2-dx_ledger.dump` (`pg_dump -Fc`, gitignored).

---

## 2. Additive Database Migration Plan

### `drizzle/0003_rls_owner_backup_compat.sql`
Sets `NO FORCE ROW LEVEL SECURITY` while keeping `ENABLE ROW LEVEL SECURITY` active, so table owner `dx_migrator` can run complete `pg_dump` backups while runtime user `dx_app_user` (`NOBYPASSRLS`) remains strictly isolated.

### `drizzle/0004_phase2_billing.sql`
Additive columns on existing tables (zero destructive drops, existing data preserved):
- `customers`: `opening_balance_paisa`, `opening_balance_date`, `opening_balance_note`, `archived_at`.
- `invoices`: `pricing_mode` (`TAX_EXCLUSIVE | TAX_INCLUSIVE`), `invoice_discount_type` (`FIXED | PERCENT`), `invoice_discount_value`, `prior_taxed_advance_base_paisa`, `reference_code`, `source_quotation_id`.
- `invoice_items`: `catalog_item_id`, `line_discount_type` (`FIXED | PERCENT`), `line_discount_value`.
- `payments`: extend method check to include `'OTHER'`; add `other_method_label`, `tax_already_accounted`, `tax_base_paisa`, `tax_vat_paisa`, `reversed_at`, `reversal_reason`, `reversed_by`.
- `expenses`: add `vendor_id`, `category_id`, `approval_status`, `payment_status`, `attachment_path`.

New tenant-scoped tables (each with `tenant_id`, `UNIQUE (tenant_id, id)`, composite FKs):
- `catalog_items` — Reusable products & services (SKU, category, unit, selling price, purchase cost, tax class, archive).
- `document_print_logs` — Append-only print/reprint request audit (`ORIGINAL`, `COPY OF ORIGINAL (n)`, `A4 | THERMAL_80MM`).
- `quotations` & `quotation_items` — Estimates with `converted_invoice_id UNIQUE` blocking duplicate conversion.
- `credit_notes` & `credit_note_items` — Immutable issued adjustment documents referencing `original_invoice_id` with mandatory `reason`.
- `debit_notes` & `debit_note_items` — Immutable issued upward adjustment documents.
- `vendors` — Supplier directory (PAN/VAT, contact, terms, archive).
- `purchases` & `purchase_items` — Supplier bills with `UNIQUE (tenant_id, vendor_id, supplier_invoice_no)` duplicate prevention.
- `vendor_payments` — Reversible supplier payments linked to vendors/purchases.
- `expense_categories` — Configurable categories (`UNIQUE (tenant_id, code)`).
- `daybook_sessions` — Register cash closing (`UNIQUE (tenant_id, branch_id, register_code, business_date_ad)`).

### `drizzle/0005_phase2_rls_and_triggers.sql`
- Immutability triggers on `credit_notes`, `credit_note_items`, `debit_notes`, `debit_note_items`.
- Append-only trigger & revoked `UPDATE`/`DELETE` grant on `document_print_logs`.
- Row-locked `check_payment_allocation_limit()` trigger on `payment_allocations` blocking over-allocation, bounced/reversed payments, refunds, and refundable security deposits.
- `ENABLE` + `FORCE ROW LEVEL SECURITY` fail-closed policy on all new tables (zero platform-admin bypass).
- Explicit least-privilege DML grants for `dx_app_user`.

---

## 3. Financial Data Model Principles

1. **Document Status ≠ Payment Status:**
   - Document status: `DRAFT`, `ISSUED`, `ADJUSTED` (derived when issued credit/debit notes exist).
   - Payment status (derived dynamically, never written to immutable invoice row): `UNPAID`, `PARTIAL`, `PAID`, `OVERDUE`.
2. **Snapshots protect history:** Editing a customer or catalogue item never alters historical `buyer_snapshot`, `seller_snapshot`, or `invoice_items`.
3. **Separate ledgers:** Receivable payments, unapplied customer advances, refundable security deposits, refunds, purchases, and operating expenses stay strictly separated.
4. **Tax-point explicitness:** `FULL_AT_INVOICE`, `VAT_ON_ADVANCE_ALREADY_ACCOUNTED`, `EXEMPT`, and `PAN_NON_VAT` are modeled distinctly to prevent double taxation.
5. **Transaction-safe numbering:** Drafts never consume official sequence numbers; issuance acquires `FOR UPDATE` row lock on `document_sequences` inside `withTenantTx` with `idempotency_keys`.

---

## 4. Controlled Milestones

| Milestone | Scope | Exit Gate |
| --- | --- | --- |
| **2A — Invoice Foundation** | Additive migrations, extended money engine, Catalogue, Customers (+ detail & statement), Invoices list, New/Edit Invoice editor, transactional DEMO issuance, A4 & 80mm thermal PDFs, CSV/Excel exports | Unit + 2A concurrency/immutability/PDF tests, `tsc`, `lint`, live browser check |
| **2B — Financial Transactions** | Payments & receipts, split/partial allocations, advances, security deposits, reversals/refunds, cheque bounce handling, Credit & Debit Notes, Quotations & invoice conversion | Allocation race test, credit note ceiling test, quote single-conversion test |
| **2C — Purchases & Expenses** | Vendors, Purchases (duplicate bill guard), Vendor payments, Expenses & categories, Daybook cash drawer closing & variance approval | Duplicate bill guard, daybook closing reconciliation test |
| **2D — Reports & Administration** | Financial reports (Sales, Purchases, Receivables Aging, Payables, Collections, Advances/Deposits, Expenses, Cash, Tax/VAT), preliminary statutory exports (*Bikri Khata*, *Kharid Khata*, Sales Return, Annex 13), full User Management, live Dashboard integration | Ledger-to-report reconciliation test (`0` paisa delta), RBAC/last-owner test |
| **2E — Final QA** | All 28 acceptance tests, security verification, Playwright E2E across `1440×900`, `768×1024`, `390×844` (light & dark), sample A4/80mm PDF inspection, docs update, final `build` | All gates green, paused before Phase 3 |

---

## 5. Acceptance Criteria (28 Mandatory Checks)

1. Concurrent invoice issuance → unique sequential numbers.
2. Duplicate issuance idempotency → zero duplicates.
3. Failed TX rollback → no sequence gaps or partial financial rows.
4. Issued invoices & line items immutable (UI, API, DB triggers).
5. PAN-only transactions enforce 0% VAT server-side.
6. Mixed taxable & exempt invoices calculate accurately.
7. Tax-inclusive & tax-exclusive pricing calculate accurately.
8. Line & invoice discounts (fixed & percentage) allocate deterministically.
9. Fractional quantities (`milli`) & `ROUND_HALF_UP` rounding accurate.
10. Partial payment balances derive accurately.
11. Customer advances cannot be allocated twice.
12. Concurrent allocations cannot overspend same payment (`FOR UPDATE` trigger).
13. Previously taxed advances do not double-charge VAT.
14. Refundable security deposits excluded from earned sales totals.
15. Payment reversals & refunds reconcile cleanly.
16. Credit notes cannot exceed allowable original invoice values.
17. Quotation conversion prevents duplicates.
18. A4 & 80mm thermal PDFs render cleanly with `DEMO — NOT A VALID TAX INVOICE`.
19. Print & reprint requests logged append-only (`ORIGINAL`, `COPY OF ORIGINAL (n)`).
20. Customer edits never modify historical invoice snapshots.
21. Cross-tenant API & DB access rejected.
22. Kitchen staff blocked from all billing/financial data (`403`).
23. Platform admin blocked from tenant financial tables.
24. Shrawan 1 FY rollover follows BS dates & `Asia/Kathmandu`.
25. Reports reconcile with underlying records to exact paisa.
26. Daybook calculates expected closing & variance accurately.
27. `DEMO` mode cannot issue live IRD tax invoices.
28. All workflows verified on desktop, tablet, and mobile.

---

## 6. Security & Compliance Assumptions

- **Security:** Every table uses `FORCE ROW LEVEL SECURITY` with fail-closed `app.current_tenant_id`; every state-changing endpoint enforces CSRF origin checks, Zod validation, RBAC permissions, and audit logging; file uploads (if used for attachments) restrict MIME types/sizes and store outside web root with randomized filenames.
- **Unresolved Nepal Regulatory Assumptions (tracked in `COMPLIANCE_CHECKLIST.md`):**
  - Exact IRD invoice template headings, field ordering, and reprint wording require verification prior to `IRD_LIVE`.
  - Advance payment VAT tax-point policy (`NON_TAXABLE_DEPOSIT` vs `TAX_INVOICE_ON_ADVANCE`) requires Nepalese CA sign-off.
  - Statutory registers (*Bikri Khata*, *Kharid Khata*, Annex 13) exported during Phase 2 are explicitly labeled **PRELIMINARY / DEMONSTRATION EXPORT**.
  - Live CBMS integration remains strictly disabled.
