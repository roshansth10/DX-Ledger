# DX Ledger — IRD Software Listing & Approval Guide (Nepal)

> [!CAUTION]
> **Do not advertise DX Ledger as "IRD-approved" or "IRD-listed" until DX Creative Studio completes the formal approval process with the Inland Revenue Department (IRD) of Nepal.**

## 1. Official References

Always verify the latest published procedures directly from the Inland Revenue Department:
- IRD official portal: https://ird.gov.np
- Electronic Billing Procedure & published listed software directory: https://ird.gov.np (Taxpayer Services / Electronic Billing)
- Official CBMS integration documentation & endpoints: `https://cbapi.ird.gov.np/api/bill` and `/api/billreturn` (confirm latest spec with IRD prior to go-live)

## 2. Pre-Submission Checklist

1. Engage a qualified **Nepalese Chartered Accountant (CA)** to sign off on:
   - Tax point / time of supply for venue booking advances & security deposits.
   - Line-level vs invoice-level discount calculation and paisa/rupee rounding policy.
   - Mandatory *Kar Bijak* (Tax Invoice), Abbreviated Tax Invoice, PAN-only Invoice, Credit Note, and Debit Note fields.
   - Exact reprint copy wording (`ORIGINAL`, `COPY OF ORIGINAL (n)`).
   - Statutory register columns (*Bikri Khata*, *Kharid Khata*, Sales Return Register, Annex 13).
   - Record retention period (6+ years baseline).
2. Complete IRD Electronic Billing Procedure application & software demonstration/inspection.
3. Verify CBMS API credentials and test against the official IRD CBMS sandbox environment.
4. Confirm whether invoice QR codes are required for the target taxpayer category and validate privacy implications (never leak buyer PII on unauthenticated public QR URLs).

## 3. Activating Official Tax Billing After Approval

Only **after** written IRD approval and taxpayer-specific authorization are obtained:
1. Record the formal approval certificate/reference inside `regulatory_approvals` (append-only audit table).
2. Set `COMPLIANCE_IRD_LISTING_APPROVED=true` on the authorized production Vercel environment.
3. In Platform Administration, move the specific authorized tenant's `regulatoryState` to `APPROVED_VAT` or `CBMS_ENABLED`.
4. Configure encrypted taxpayer CBMS credentials under **Settings → CBMS Integration**.
5. Run end-to-end sandbox/live reconciliation checks verifying HTTP `200` acceptance, `101` duplicate handling, and error queue alerting.
