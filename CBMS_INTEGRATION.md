# DX Ledger — CBMS Integration Guide

DX Ledger includes a production-structured **Central Billing Monitoring System (CBMS)** integration adapter at `src/modules/billing/cbms.ts` and management UI at **Settings → CBMS Integration** (`/settings/cbms`).

> [!IMPORTANT]
> **Current Status:** Hard-blocked while `COMPLIANCE_IRD_LISTING_APPROVED=false`. No live HTTP requests are transmitted to IRD servers until official IRD approval and taxpayer-specific credentials are configured.

## 1. Architecture & Guarantees

- **Encrypted Credentials:** CBMS username/password are encrypted server-side with **AES-256-GCM** using `APP_ENCRYPTION_KEY`. Credentials are never returned to the browser or written into logs.
- **Transactional Outbox (`cbms_outbox`):** Every bill/return enqueue executes atomically inside the database transaction that issues the invoice/credit note.
- **Redacted Logging:** `redactCbmsLog()` strips passwords, tokens, and authorization headers before saving response diagnostics.
- **Idempotency & Reconciliation:** Duplicate responses (`101`) reconcile cleanly rather than creating endless retry loops.

## 2. Official Payload & Endpoints

- **Invoice Sync:** `POST https://cbapi.ird.gov.np/api/bill`
- **Credit Note / Return Sync:** `POST https://cbapi.ird.gov.np/api/billreturn`
- Dates formatted in Bikram Sambat (`YYYY.MM.DD`), fiscal year (`2083.084`).

## 3. Response Code Handling

| IRD Response Code | Meaning | DX Ledger Outbox Action |
| --- | --- | --- |
| `200` | Accepted successfully | Mark `SYNCED` |
| `101` | Bill already exists (duplicate) | Reconcile & mark `SYNCED` (log duplicate note) |
| `100` | Credential mismatch | Mark `FAILED` (requires credential fix) |
| `102` | Value / save error | Mark `FAILED` (requires inspection) |
| `103` | Unknown / URL mismatch | Mark `FAILED` (verify endpoint URL) |
| `104` | Invalid model | Mark `FAILED` (verify payload schema) |
| Network timeout / 5xx | Ambiguous delivery outcome | Mark `UNCERTAIN` (manual reconciliation before retry to avoid silent duplicates) |

## 4. Manual Recovery Workflow

1. Open **Settings → CBMS Integration** (requires `settings:manage` permission).
2. Inspect failed or `UNCERTAIN` outbox entries and their redacted diagnostic message.
3. Verify connectivity/credentials, then click **Retry** (invokes `POST /api/settings/cbms?retryId=<uuid>`).
4. Once `COMPLIANCE_IRD_LISTING_APPROVED=true` and taxpayer credentials are verified, retry drains queued entries safely.
