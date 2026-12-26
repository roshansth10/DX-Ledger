# DX Ledger — Backup & Restore Procedures

## 1. Retention Policy

- Statutory baseline: **minimum 6 years** of immutable financial records (subject to final confirmation by a Nepalese Chartered Accountant under the Income Tax Act & VAT Act).
- Database backups must be **encrypted at rest**, stored separately from application servers, and never committed to Git (`backups/` and `*.dump` are gitignored).

## 2. Creating a Backup (PostgreSQL 18)

```powershell
$pgBin = "C:\Program Files\PostgreSQL\18\bin"
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
& "$pgBin\pg_dump.exe" --format=custom --no-owner --no-acl --file="backups\dx_ledger-$timestamp.dump" "<MIGRATION_DATABASE_URL>"
```

For cloud **Neon PostgreSQL**, additionally rely on Neon automated point-in-time recovery (PITR) and schedule periodic off-site encrypted `pg_dump` exports.

## 3. Verified Pre-Phase-5 Backup & Restore Drill (2026-12-26)

- **Artifact:** `backups/pre-phase5-dx_ledger.dump` (`295,768` bytes, created `2026-12-26 12:56:04 UTC`)
- **Format:** PostgreSQL custom archive (`-Fc`)
- **TOC verification (`pg_restore --list`):**
  - Total TOC entries: `596`
  - `TABLE DATA` entries: `55`
  - `POLICY` entries: `51`
  - `TRIGGER` entries: `10`
  - `CONSTRAINT` entries: `257`
- **Non-destructive SQL stream restore (`pg_restore --file=-`):**
  - Output lines: `4,143`
  - `ENABLE ROW LEVEL SECURITY` statements: `48`
  - `EXCLUDE USING gist` booking constraints: `2`
  - Verified `COPY public.tenants` and `COPY public.invoices` payloads present
- **Least-privilege confirmation:** `dx_migrator` returned `rolcreatedb = f` and `rolsuper = f`, confirming the migration role cannot drop/create arbitrary databases.

> [!NOTE]
> A full database restore into a temporary live database (`dx_ledger_restore_drill`) should be executed periodically using a privileged DBA account locally or a **Neon database branch** in cloud staging, verifying row counts, RLS policies, triggers, and GiST exclusion constraints before dropping the drill DB/branch.

### Verified Live Cloud Neon Backup & Restore Drill (2026-12-26)

- **Source Database:** Neon `dx_ledger_prod` (`ap-southeast-1` Singapore, PostgreSQL 18.7)
- **Dump Command:** `pg_dump --format=custom --schema=public --no-owner --no-acl` (`363,608` bytes)
- **Restore Target:** Temporary Neon database `dx_ledger_restore_drill` (pre-created `pgcrypto` + `btree_gist`, `public` schema owned by `dx_migrator`, filtered `pg_restore --use-list` excluding `CREATE SCHEMA public` / `COMMENT ON SCHEMA public`, `--exit-on-error`)
- **Verified AS restricted pooled `dx_app_user` (`rolsuper=false, rolbypassrls=false`):**
  - Data: `tenants=1`, `invoices=3`, `invoice_items=2`, `payments=4`, `allocations=3`, `bookings=5`
  - Guards & schema: `indexes=144`, `rls_tables=51`, `policies=55`, `gist_exclusions=2`, `triggers=10`
- **Cleanup:** `DROP DATABASE dx_ledger_restore_drill WITH (FORCE)` and temporary local dump/list files deleted.
- **Note for Full Production Restore:** After `pg_restore`, re-apply least-privilege column/table grants matching migrations `0002`/`0005`/`0007`/`0009`/`0011` (append-only `UPDATE`/`DELETE` revocations on `audit_logs`, `document_print_logs`, `venue_booking_history`, `regulatory_approvals`).

---

## 4. Restore Procedure (Disaster Recovery)

1. Provision a clean target database (matching PostgreSQL major version).
2. Ensure required extensions exist: `CREATE EXTENSION IF NOT EXISTS pgcrypto; CREATE EXTENSION IF NOT EXISTS btree_gist;`.
3. Create roles `dx_migrator` and `dx_app_user` (non-superuser, `NOBYPASSRLS`).
4. Restore archive:
   ```powershell
   & "$pgBin\pg_restore.exe" --dbname="<TARGET_DB_URL>" --no-owner --no-acl --exit-on-error "backups\<BACKUP_FILE>.dump"
   ```
5. Re-apply grants check for `dx_app_user` and verify table row counts, invoice totals, RLS enforcement, and GiST constraints.
6. Update `DATABASE_URL` in Vercel only after smoke testing the restored instance.
7. Log the restore incident and verification evidence in `INCIDENT_RESPONSE.md`.

## 5. RPO / RTO Targets

- **Cloud (Neon PITR + daily snapshot):** target RPO ≤ 15 minutes (plan-dependent), RTO ≤ 30 minutes.
- **Off-site `pg_dump`:** daily encrypted export retained per statutory retention schedule.
