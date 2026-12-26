# DX Ledger — Test Plan & Calculation Fixtures

**Test Runner (Unit & Integration):** Vitest (integration runs against real local PostgreSQL 18 database `dx_ledger_test` with RLS, triggers, and `btree_gist` enabled)  
**Test Runner (E2E & Visual):** Playwright across Desktop (`1440×900`), Tablet (`768×1024`), and Mobile (`390×844`)  
**Policy:** No phase advances until relevant unit, integration, lint, typecheck, build, and browser visual checks pass.

---

## 1. Testing Pyramid

| Layer | Directory | Target Coverage |
| --- | --- | --- |
| Unit Tests | `tests/unit/` | `BigInt` paisa math, tax/discount/rounding rules, BS/AD conversion boundaries, Shrawan 1 FY rollover, Nepali lakh/crore amount-in-words, secret redaction |
| Integration Tests | `tests/integration/` | Real PostgreSQL RLS tenant isolation, `EXCLUDE USING gist` booking concurrency, immutability triggers, row-locked sequential numbering, idempotency keys, payment allocation invariants, CBMS outbox retries, disabled-module API gates |
| E2E / Visual Tests | `tests/e2e/` | Login/MFA/logout, invoice creation & issuance, payment recording, booking calendar & conflict UI, Kitchen BEO margin hiding, public inquiry → CRM intake, responsive layouts |
| Operational Drills | `scripts/` | Encrypted `pg_dump` backup + clean-DB `pg_restore` verification drill |

---

## 2. Mandatory 20-Scenario Test Matrix

| # | Scenario | Type | Test File / Target | Key Assertions |
| --- | --- | --- | --- | --- |
| 1 | Two staff confirm overlapping bookings simultaneously | Integration | `tests/integration/booking-concurrency.test.ts` | Using `Promise.all` across 2 DB connections, exactly 1 succeeds and 1 fails with `23P01` (`exclusion_violation` mapped to HTTP `409`) |
| 2 | Full-day booking conflicts with morning, day, and evening shifts | Integration | `tests/integration/booking-overlap.test.ts` | Every overlapping combination (in both directions: full-day first, shift first, custom time range) is rejected by PostgreSQL |
| 3 | Expired tentative holds release availability | Integration | `tests/integration/hold-expiry.test.ts` | Hold with `hold_expires_at < now()` transitioned to `EXPIRED_HOLD`; subsequent booking for same hall & slot succeeds |
| 4 | Finalized invoice cannot be edited or deleted (even by Owner / direct SQL) | Integration | `tests/integration/immutability.test.ts` | API `PATCH`/`DELETE` return `403`/`409`; direct SQL `UPDATE`/`DELETE` on `invoices` & `invoice_items` raises trigger exception |
| 5 | Correction produces adjustment document with audit trail | Integration | `tests/integration/adjustments.test.ts` | Issuing Credit Note creates linked `CN` record with mandatory reason, reduces receivable balance, appends `audit_logs` entry; original invoice untouched |
| 6 | Invoice numbers remain unique under concurrent issuance | Integration | `tests/integration/invoice-numbering.test.ts` | 20 parallel `issueInvoice()` calls produce 20 strictly unique, gap-free sequential numbers |
| 7 | Failed DB transaction leaves no inconsistent financial records | Integration | `tests/integration/tx-rollback.test.ts` | Forced error after sequence lock rolls back sequence increment, invoice row, outbox row, and audit row atomically |
| 8 | Fiscal-year rollover on Shrawan 1 (`Asia/Kathmandu`) | Unit + Int | `tests/unit/nepali-date.test.ts` | `2083-03-31/32 23:59:59 +05:45` maps to `2082/83`; `2083-04-01 00:00:00 +05:45` (`UTC 18:15` prior day) maps to `2083/84` |
| 9 | BS/AD conversion at month and year boundaries | Unit | `tests/unit/nepali-date.test.ts` | Round-trip `AD → BS → AD` exact for Baisakh 1, Shrawan 1, Poush, Chaitra end, leap years across BS `2080–2086` |
| 10 | PAN-only invoices do not charge VAT | Unit + Int | `tests/unit/tax-calc.test.ts` | `invoice_type = 'PAN_BILL'` or non-VAT tenant forces `vat_paisa = 0n` server-side even if client sends `TAXABLE_13` |
| 11 | Taxable invoices calculate discount, VAT, and rounding accurately | Unit | `tests/unit/tax-calc.test.ts` | Fixtures A, B, C, D below match exact integer paisa values |
| 12 | Partial payments, advances, and refundable deposits are not double-counted | Integration | `tests/integration/payment-ledgers.test.ts` | `SECURITY_DEPOSIT` excluded from revenue & A/R; advance allocated once reduces balance due without duplicating collected cash |
| 13 | Duplicate payment requests do not create duplicate receipts | Integration | `tests/integration/idempotency.test.ts` | Replaying same `idempotency_key` returns original receipt ID with HTTP `200`/`201` and creates 1 DB row |
| 14 | Reprints follow copy labeling and audit rules | Integration + E2E | `tests/integration/reprint-audit.test.ts` | 1st print = `ORIGINAL`, 2nd = `COPY OF ORIGINAL (1)`, 3rd = `COPY OF ORIGINAL (2)`; `document_print_logs` append-only |
| 15 | Tenant isolation blocks cross-tenant API & ID manipulation | Integration | `tests/integration/tenant-isolation.test.ts` | Staff of Tenant A requesting Tenant B's invoice/customer/payment/hall ID receives `404`; raw SQL under `dx_app_user` returns 0 rows |
| 16 | Disabled venue features blocked on direct URL & API calls | Integration + E2E | `tests/integration/module-gating.test.ts` | **Himalaya Advisory** (`venue_banquet` disabled) gets `403` on `/api/venue/*` and `404`/redirect on `/venue/*`; nav group hidden |
| 17 | Financial reports reconcile against ledger records | Integration | `tests/integration/reports-reconcile.test.ts` | Dashboard totals, Sales Register, A/R aging, and Daybook match raw ledger sums to the exact paisa (`0` delta) |
| 18 | CBMS failures logged and recoverable without duplicate submissions | Integration | `tests/integration/cbms-outbox.test.ts` | Simulated HTTP `500`/timeout marks `RETRYING` → `FAILED` with redacted log; retry uses same `dedupe_key` and transitions cleanly to `SYNCED` |
| 19 | Database backup restoration succeeds | Drill | `scripts/test-restore.ps1` | Encrypted `pg_dump` restored into fresh `dx_ledger_restore_check` DB; row counts, triggers, RLS, and GiST constraints verified |
| 20 | Billing, calendar, and reports work on desktop, tablet, and mobile | E2E | `tests/e2e/responsive.spec.ts` | Playwright checks zero horizontal overflow, visible key controls, and clean screenshots at `1440×900`, `768×1024`, `390×844` |

---

## 3. Calculation Test Fixtures

### Fixture A — Full Tax Treatment on Final Invoice (Matches Section 15 & `new-invoice.jpg`)
Precondition: Tenant is VAT-registered; advance of `NPR 120,000.00` was recorded as `CUSTOMER_ADVANCE` (`tax_point_mode = 'FULL_AT_INVOICE'`).

| Line / Field | Calculation | Exact Value (NPR) | Integer Paisa (`BIGINT`) |
| --- | --- | ---: | ---: |
| Banquet package (`400 × 1,200.00`) | `400 * 120000` | `480,000.00` | `48000000` |
| Stage decoration (`1 × 25,000.00`) | `1 * 2500000` | `25,000.00` | `2500000` |
| Additional service (`1 × 5,000.00`) | `1 * 500000` | `5,000.00` | `500000` |
| **Subtotal** | Sum of lines | **`510,000.00`** | **`51000000`** |
| Eligible discount | Invoice discount | `-10,000.00` | `-1000000` |
| **Taxable value** | `510,000 − 10,000` | **`500,000.00`** | **`50000000`** |
| VAT (13%) | `500,000 × 0.13` | `65,000.00` | `6500000` |
| **Gross invoice total** | `500,000 + 65,000` | **`565,000.00`** | **`56500000`** |
| Previously allocated advance | From `ADV-0142` | `-120,000.00` | `-12000000` |
| **Remaining balance due** | `565,000 − 120,000` | **`445,000.00`** | **`44500000`** |

Amount in words: `Five Lakh Sixty-Five Thousand Rupees Only` (for gross invoice total).

### Fixture B — VAT Already Accounted on Advance Tax Invoice
Precondition: Customer previously paid `NPR 120,000.00` gross (`NPR 106,194.69` taxable base + `NPR 13,805.31` VAT already declared on Advance Tax Invoice `INV-ADV-001`).

| Field | Calculation | Exact Value (NPR) | Integer Paisa (`BIGINT`) |
| --- | --- | ---: | ---: |
| Final taxable supply | `510,000 − 10,000` | `500,000.00` | `50000000` |
| Full VAT on supply (13%) | `500,000 × 0.13` | `65,000.00` | `6500000` |
| Less prior taxed advance base | From `INV-ADV-001` | `-106,194.69` | `-10619469` |
| Less prior declared VAT | From `INV-ADV-001` | `-13,805.31` | `-1380531` |
| Net additional taxable base | `500,000 − 106,194.69` | `393,805.31` | `39380531` |
| **Net additional VAT** | `65,000 − 13,805.31` | **`51,194.69`** | **`5119469`** |
| **Net balance payable** | `393,805.31 + 51,194.69` | **`445,000.00`** | **`44500000`** |

*Assertion:* Total VAT recognized across Advance Tax Invoice + Final Invoice equals **exact** `65,000.00` (`6500000n` paisa) — zero double taxation.

---

## 4. Phase 4 Public Website Integration Tests (`tests/integration/phase4-public-website.test.ts`)

Verified against real PostgreSQL 18 (`dx_ledger_test`, runtime role `dx_app_user`):
1. Published venue resolves by slug; unpublished draft sites and venue-disabled tenants return `null`/404.
2. Archived and `is_public = false` halls excluded; `estimatedCostPaisa` stripped from public package projections.
3. Live public availability respects full-day vs shift overlaps, releases expired tentative holds, and leaks zero booking/customer PII.
4. Server-authoritative cost estimator enforces `minGuests`, calculates exact `BigInt` paisa totals + 13% VAT, and rejects unpublished package/version/add-on IDs.
5. Valid public inquiry persists to `venue_inquiries` (`source = 'WEBSITE'`, `stage = 'INQUIRY'`), fires `in_app_notifications`, deduplicates retries via `idempotency_key`, rejects honeypot spam, strips HTML/XSS tags, and creates zero bookings/invoices.
6. Persistent PostgreSQL windowed rate limiter (`public_rate_limits`) blocks excessive requests.
7. RBAC (`venue:website_manage` restricted to `OWNER`/`MANAGER`) and media upload security (rejects SVG, HTML, scripts, oversized files; accepts valid PNG/JPEG/WebP and strips JPEG EXIF APP1 metadata).

### Fixture C — PAN-Only & Exempt Transactions
- PAN-only business (`vat_registered = false`): Subtotal `100,000.00`, Discount `5,000.00`, Taxable `0.00`, Exempt/Non-VAT `95,000.00`, VAT `0.00`, Grand Total `95,000.00`.
- Mixed VAT + Exempt lines (`tax_class = 'TAXABLE_13'` and `'EXEMPT'`): VAT applies strictly to the taxable subtotal after proportional discount allocation.

### Fixture D — Rounding Edge Cases (`ROUND_HALF_UP`)
- Taxable `100.05` (`10005` paisa) × `13%` = `13.0065` → rounds to `13.01` (`1301` paisa).
- Taxable `100.04` (`10004` paisa) × `13%` = `13.0052` → rounds to `13.01` (`1301` paisa).
- Taxable `100.03` (`10003` paisa) × `13%` = `13.0039` → rounds to `13.00` (`1300` paisa).

---

## 4. Security & Privilege Boundary Tests

1. **Kitchen / Event Staff Redaction:** `GET /api/venue/beos/[id]` and `/venue/event-orders/[id]` return HTTP `200` with menu/schedule/guests and **zero** price, cost, invoice, or margin keys. Direct calls to `/api/reports/*`, `/api/invoices/*`, `/api/venue/profitability` return `403`.
2. **Cashier Limits:** Cashier can create/issue invoices and record payments, but cannot edit tax configuration, delete drafts belonging to others, grant roles, or approve daybook closure (`403`).
3. **Platform Admin Support Gate:** Platform admin attempting to query Tenant A's `/api/invoices` without an active Owner-approved `support_access_grants` row receives `403` and logs an unauthorized attempt.
4. **Public Site PII Check:** `/api/public/v/[slug]/availability` returns strictly `{ date, shift, status }` — zero customer names, phone numbers, event titles, or monetary values.
5. **Unauthenticated & CSRF Check:** Requests without valid session cookie receive `401`; cross-origin state-changing requests receive `403`.
