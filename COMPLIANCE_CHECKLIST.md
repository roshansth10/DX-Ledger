# DX Ledger — Compliance Readiness Checklist (Nepal / IRD)

> [!WARNING]
> **Compliance Positioning:** DX Ledger is engineered for **IRD electronic billing compliance readiness**. It is **NOT** IRD-approved, IRD-certified, or officially listed until DX Creative Studio completes the applicable Inland Revenue Department (IRD) verification, listing, and approval processes. Do **not** advertise or market this product as IRD-approved beforehand.

---

## 1. Key Technical Corrections Reflected in DX Ledger

| Common Assumption | Corrected Engineering Approach |
| --- | --- |
| "PostgreSQL is mandatory for IRD" | PostgreSQL is an architectural choice (IRD's published list also includes MySQL and SQL Server software). |
| "Implementing checklist = IRD compliant" | Technical controls enable **readiness**; official electronic tax billing requires completing applicable IRD listing/approval procedures. |
| "Tax invoice only after final event settlement" | Nepal's VAT Act recognizes delivery, invoice issuance, and **payment/advance** when determining time of supply. Tax point is modeled separately from payment collection. |
| "No editing via UI only" | Immutability is enforced at UI, API, **and PostgreSQL trigger/privilege layers**. |
| "Mandatory QR code on every bill" | QR facility stays **disabled** until official payload, verification, and buyer-PII privacy rules are validated. |
| "Event revenue − direct cost = Net Profit" | Reports strictly label this **Event Contribution Margin** unless overhead/indirect costs are included. |

---

## 2. Implemented Technical Readiness Controls

- [x] **Compliance Activation Gate:** `tenants.compliance_mode` defaults to `'DEMO'`; official live mode (`'IRD_LIVE'`) requires server env flag `COMPLIANCE_IRD_LISTING_APPROVED=true` AND explicit Owner activation.
- [x] **Demo Watermarking:** All documents generated while `compliance_mode = 'DEMO'` display clear `DEMO — NOT A VALID TAX INVOICE` labeling in UI, A4 PDF, and 80mm thermal PDFs.
- [x] **Document Immutability:** PostgreSQL `BEFORE UPDATE OR DELETE` triggers block modification/deletion of finalized `invoices`, `invoice_items`, `credit_notes`, `credit_note_items`, `debit_notes`, and `debit_note_items`.
- [x] **Adjustment Workflow:** Corrections require issuing a linked `credit_notes` or `debit_notes` document with a mandatory reason, original-invoice row lock (`FOR UPDATE`), credit ceiling check, and full audit log.
- [x] **Sequential Numbering:** Drafts never consume official numbers. Issued documents allocate sequential numbers inside row-locked (`FOR UPDATE`) DB transactions keyed by `(tenant_id, fiscal_year_id, series_code)` with uniqueness constraints and idempotency keys.
- [x] **Fiscal Year Rollover:** Shrawan 1 rollover evaluated strictly in `Asia/Kathmandu` timezone using deterministic BS/AD conversion.
- [x] **Integer Paisa Math:** All calculations use `BigInt` paisa (`ROUND_HALF_UP`); zero floating-point math.
- [x] **Reprint Audit & Copy Labeling:** `document_print_logs` (append-only, `UPDATE`/`DELETE` revoked from `dx_app_user`) records every print/reprint request (`ORIGINAL`, `COPY OF ORIGINAL (n)`). UI never claims a physical printer actually succeeded unless confirmed.
- [x] **Append-Only Audit Logs:** All issuances, adjustments, payment changes, reversals, cheque bounces, reprints, permission edits, daybook closings, login events, and config changes logged with secret redaction.
- [x] **CBMS Adapter Readiness (Hard-Gated):** Production-structured adapter implemented at `src/modules/billing/cbms.ts` with official IRD endpoint mapping (`https://cbapi.ird.gov.np/api/bill` & `/api/billreturn`), AES-256-GCM encrypted credentials, transactional outbox (`cbms_outbox`), redacted diagnostics (`redactCbmsLog`), `200`/`101`/`100`/`102`/`104`/timeout→`UNCERTAIN` handling, and manual recovery UI (`/settings/cbms`). **Live transmission remains strictly blocked** until `COMPLIANCE_IRD_LISTING_APPROVED=true`.
- [x] **Phase 5 Devanagari Font & Non-Tax Document Safeguards:** Bundled SIL OFL `NotoSansDevanagari-Regular.ttf` in `src/assets/fonts/` for crisp Nepali script rendering in A4 & 80mm thermal PDFs. Heading displays `TAX INVOICE (कर बीजक)` **only** when `complianceMode === 'IRD_LIVE'` AND `COMPLIANCE_IRD_LISTING_APPROVED=true`; otherwise PDFs stamp `DEMO — NOT A VALID TAX INVOICE` or `NON-TAX DOCUMENT — PENDING IRD VERIFICATION`.
- [x] **Phase 5 Regulatory Approval Audit Table:** Append-only `regulatory_approvals` table (`UPDATE`/`DELETE` revoked from `dx_app_user`) tracks future written approvals and tenant activation gates.
- [x] **Phase 5 Clean Onboarding & Commercial UI Separation:** Demo UI clutter removed while preserving legal non-tax document stamps; demo seed scripts guarded against production execution (`ALLOW_DEMO_SEED !== 'true'`); Platform Admin onboards clean workspaces via single-use SHA-256 hashed invite tokens.
- [x] **Statutory Register Readiness (Preliminary):** Exports (CSV with formula-injection protection, Excel `.xlsx`, and landscape PDF) implemented for *Bikri Khata*, *Kharid Khata*, Sales Return / Credit Note Register, Annex 13, and VAT Summary — all explicitly stamped `PRELIMINARY — DEMONSTRATION EXPORT (NOT IRD-APPROVED)`.
- [x] **Record Retention Floor:** Database schema enforces `retention_years >= 6` as baseline (archive/soft-delete only; zero destructive purge of financial records).
- [x] **Phase 3 Venue `DEMO` Mode Enforcement:** Venue quotations (`QUOTATION / ESTIMATE — NOT A TAX INVOICE`) and final event settlement delta invoices (`DEMO — NOT A VALID TAX INVOICE`) remain strictly gated to `DEMO` mode and never mutate previously issued invoices.
- [x] **Projected vs Recognized Financial Separation:** Venue Dashboard, Bookings, and Event Profitability clearly separate projected booking value, issued invoiced sales (adjusted for credit/debit notes, excluding output VAT), collected cash/advances, and refundable security deposits.
- [x] **Event Contribution Margin Labeling:** Venue profitability reports strictly label recognized event revenue (excl. VAT) minus direct event costs as **Event Contribution Margin**, never Net Profit, and flag preliminary status when direct costs remain unallocated.
- [x] **BEO & Kitchen Confidentiality Boundary:** `venue_beos` stores zero cost/pricing/margin columns, `KITCHEN_EVENT_STAFF` booking responses are stripped server-side via `redactBookingForKitchen()`, and `/api/venue/profitability` + `/api/venue/packages` return `403`.
- [x] **Public Projection PII Redaction (Phase 4 Readiness):** `src/modules/venue/public-projections.ts` exposes only boolean/shift availability without customer names, event types, or internal notes; public inquiries never auto-confirm bookings.
- [x] **Double-Booking & History Integrity:** PostgreSQL GiST exclusion constraints on `venue_reservations.blocked_range` and `venue_hall_allocations.blocked_range` reject overlapping active reservations (including setup/cleanup buffers and multi-hall events) atomically; `venue_booking_history` is append-only (`UPDATE`/`DELETE` revoked from `dx_app_user`).
- [x] **Phase 4 Public Website Security & Privacy:** Public sites require `venue_banquet` + `public_venue_site` + `PUBLISHED` status (running under `dx_app_user` `NOBYPASSRLS` via `withPublicTenantTx`). Live availability returns only `AVAILABLE`/`UNAVAILABLE` (zero customer/booking/hold PII). Cost estimator is server-authoritative (`BigInt` paisa) with explicit VAT disclosure and non-binding disclaimers. Public inquiries use honeypot, persistent PostgreSQL rate limiting, idempotency keys, HTML stripping, and privacy acknowledgment, and never auto-confirm bookings or issue invoices. Fictional demo venues remain `noindex` and excluded from `sitemap.xml`. Media uploads enforce magic-byte checks (`JPEG`/`PNG`/`WEBP`), `<= 5 MB`, and JPEG EXIF stripping.

---

## 3. Outstanding Legal & Regulatory Verification Tasks (Pre-Live Gate)

These items **must** be verified by DX Creative Studio together with a qualified Nepalese Chartered Accountant (CA) / tax advisor and current official IRD documentation before enabling `IRD_LIVE`:

- [ ] **IRD Electronic Billing Procedure Listing:** Confirm exact software listing application requirements, testing checklist, and approval workflow for multi-tenant SaaS billing software.
- [ ] **Official Invoice Format & Mandatory Fields:** Verify required headers, column labels, font/layout rules, and mandatory buyer/seller details for:
  - Standard Tax Invoice (*Kar Bijak*)
  - Abbreviated Tax Invoice (*Sankshipta Kar Bijak*) and value threshold
  - PAN-only (non-VAT) Invoice
  - Credit Note / Debit Note formats
- [ ] **Time of Supply / Banquet Advance Tax Treatment:** Obtain written CA sign-off on when 13% VAT becomes due for:
  - Tentative booking hold fees
  - Non-refundable banquet booking advances
  - Refundable security deposits (verify separate liability ledger treatment)
  - Final settlement adjustments (extra plates, overtime, damages)
- [ ] **Discount & Rounding Policy:** Confirm line-level vs invoice-level discount tax treatment and paisa/rupee rounding conventions accepted during IRD audits.
- [ ] **Reprint Copy Labeling Text:** Confirm exact English/Nepali wording required for first print vs subsequent reprints and whether reprint counts must appear on both A4 and 80mm thermal receipts.
- [ ] **Statutory Registers & Annex 13:** Verify exact columns, ordering, grouping, and filing thresholds for *Bikri Khata*, *Kharid Khata*, Sales Return Register, and Annex 13.
- [ ] **QR Code Requirements & Privacy:** Verify whether QR codes are required for the target taxpayer category, the exact payload specification, and ensure no sensitive buyer personal data is exposed publicly without authorization.
- [ ] **Official CBMS API Specification:** Obtain current official IRD CBMS sandbox & production API documentation, exact JSON field names, authentication headers, error codes, and retry/SLA expectations.
- [ ] **Statutory Retention Period:** Confirm whether 6 years from end of fiscal year satisfies all current Income Tax Act / VAT Act retention rules (including pending audit extensions).
- [ ] **Data Residency & Cloud Hosting:** Confirm whether production database hosting location or encrypted backup storage has regulatory restrictions for Nepalese taxpayers.

---

## 4. Unresolved Assumptions Log

| ID | Assumption | Owner / Approver | Impact |
| --- | --- | --- | --- |
| A-01 | `advance_tax_policy` defaults to `NON_TAXABLE_DEPOSIT` in demo mode; configurable to `TAX_INVOICE_ON_ADVANCE` per tenant | Nepalese CA | High — affects VAT timing on booking advances |
| A-02 | `retention_years = 6` minimum baseline | Legal / CA | Medium — backup storage & archive policy |
| A-03 | Discount allocated proportionally across taxable vs exempt items when mixed on one invoice | Nepalese CA | High — tax calculation accuracy |
| A-04 | Invoice numbering format `INV-2083/84-000001` (or IRD-mandated series format) | IRD listing spec | High — invoice header & CBMS payload |
| A-05 | South Asian (`1,20,000.00`) vs International (`120,000.00`) display grouping preference | Product Owner | Low — UI/PDF formatting |
| A-06 | Offline mode forbids issuing official invoices; draft-only local recovery permitted | Product / Compliance | Medium — prevents sequence gaps & duplicate numbers |

---

## 5. Official IRD Reference Verification Log

| Reference | Official URL | Checked Date | Status |
| --- | --- | --- | --- |
| IRD Portal & Electronic Billing Procedure | https://ird.gov.np | 2026-12-26 | Pending formal software listing submission |
| IRD CBMS API Live Endpoints (`/api/bill`, `/api/billreturn`) | `https://cbapi.ird.gov.np/api/bill` | 2026-12-26 | Documented codes (`200`, `100`, `101`, `102`, `103`, `104`); live calls hard-blocked |
| Nepal VAT Act (Time of Supply / Advances) | https://ird.gov.np | 2026-12-26 | Architectural support built; requires written CA sign-off |

See `IRD_APPROVAL_GUIDE.md` and `CBMS_INTEGRATION.md` for activation workflows.
