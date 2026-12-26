# DX Ledger — Database Migration Guide

## 1. Migration Philosophy

- All schema changes are **additive, ordered, version-controlled raw SQL files** inside `drizzle/`.
- **Never** modify a migration file that has already been applied to staging or production.
- **Never** run migrations automatically inside `next build` or Vercel build commands.
- Migrations execute using the dedicated `dx_migrator` role (`MIGRATION_DATABASE_URL`, direct unpooled connection).

## 2. Current Migration History

| File | Purpose |
| --- | --- |
| `0001_phase1_foundation.sql` | Core tenants, users, sessions, memberships, fiscal years, modules, audit logs |
| `0002_phase1_rls_and_grants.sql` | Phase 1 RLS policies and least-privilege `dx_app_user` grants |
| `0003_phase2_billing_schema.sql` | Invoices, items, quotations, payments, allocations, credit/debit notes, purchases, expenses, daybook |
| `0004_phase2_rls_and_immutability.sql` | Immutability triggers, append-only logs, Phase 2 RLS policies |
| `0005_phase2_no_force_rls.sql` | Switches tenant tables to `NO FORCE ROW LEVEL SECURITY` so `dx_migrator` manages schema safely while `dx_app_user` remains strictly filtered |
| `0006_phase3_venue_schema.sql` | Halls, shifts, packages, menu items, inquiries, reservations, allocations, GiST exclusion constraints, BEOs |
| `0007_phase3_venue_rls_and_grants.sql` | Phase 3 RLS policies and append-only `venue_booking_history` grants |
| `0008_phase4_public_venue_website.sql` | Public venue website settings, gallery/media assets, rate limit & inquiry integration schema |
| `0009_phase4_rls_and_grants.sql` | Phase 4 RLS policies and public projection boundaries |
| `0010_phase5_production_and_cbms.sql` | Production lifecycle columns, `auth_tokens`, `regulatory_approvals`, `cbms_configurations`, `cbms_outbox`, `scheduled_job_runs` |
| `0011_phase5_rls_and_grants.sql` | Phase 5 fail-closed RLS and least-privilege grants (`UPDATE`/`DELETE` revoked on `regulatory_approvals`) |

## 3. Running Migrations

### Local Development & Test
```powershell
pnpm db:migrate
pnpm db:migrate:test
```

### Cloud Staging / Production
1. Take a Neon branch/snapshot or `pg_dump` backup first.
2. Point `MIGRATION_DATABASE_URL` to the **direct** (unpooled) `dx_migrator` URL with `?sslmode=require`.
3. Run:
   ```powershell
   pnpm db:migrate
   ```
4. Verify `dx_app_user` role flags:
   ```sql
   SELECT rolname, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole
   FROM pg_roles
   WHERE rolname IN ('dx_app_user', 'dx_migrator');
   ```
   Expected: both roles have `rolsuper = f`, `rolbypassrls = f`, `rolcreatedb = f`, `rolcreaterole = f`.
5. Run integration checks against staging before promoting the migration to production.

## 4. Handling Schema Failures

- Each SQL migration runs inside a transaction where supported. If a migration fails, inspect the error, fix in a new additive migration (or on a fresh staging branch), and re-verify before touching production.
- Do not copy fictional local/demo rows into production databases.
