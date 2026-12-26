-- DX Ledger — Migration 0003: Allow Table-Owner (dx_migrator) Full Backups Under RLS
-- dx_app_user is NOT the table owner and has NOBYPASSRLS, so ENABLE ROW LEVEL SECURITY
-- continues to strictly isolate every runtime query while pg_dump/pg_restore as dx_migrator
-- captures complete multi-tenant backups without failing on RLS policies.

DO $$
DECLARE
  tbl TEXT;
  rls_tables TEXT[] := ARRAY[
    'fiscal_years',
    'tax_rates',
    'idempotency_keys',
    'document_sequences',
    'customers',
    'invoices',
    'invoice_items',
    'payments',
    'payment_allocations',
    'expenses',
    'venue_halls',
    'venue_reservations',
    'venue_inquiries',
    'tenant_memberships',
    'tenant_modules',
    'tenant_branches',
    'support_access_grants',
    'audit_logs'
  ];
BEGIN
  FOREACH tbl IN ARRAY rls_tables LOOP
    EXECUTE format('ALTER TABLE %I NO FORCE ROW LEVEL SECURITY;', tbl);
  END LOOP;
END
$$;
