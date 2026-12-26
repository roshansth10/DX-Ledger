-- DX Ledger — Migration 0002: Immutability Triggers, Append-Only Guards & Row-Level Security

-- =========================================================================
-- 1. Immutability Triggers for Finalized Financial Documents
-- =========================================================================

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

DROP TRIGGER IF EXISTS trg_invoices_immutable ON invoices;
CREATE TRIGGER trg_invoices_immutable
  BEFORE UPDATE OR DELETE ON invoices
  FOR EACH ROW EXECUTE FUNCTION prevent_finalized_document_mutation();

CREATE OR REPLACE FUNCTION prevent_issued_invoice_item_mutation()
RETURNS trigger AS $$
DECLARE
  parent_status TEXT;
  target_invoice_id UUID;
BEGIN
  target_invoice_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.invoice_id ELSE NEW.invoice_id END;
  SELECT status INTO parent_status FROM invoices WHERE id = target_invoice_id;
  IF parent_status = 'ISSUED' THEN
    RAISE EXCEPTION 'Line items of issued invoice (%) cannot be modified or deleted', target_invoice_id
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_invoice_items_immutable ON invoice_items;
CREATE TRIGGER trg_invoice_items_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON invoice_items
  FOR EACH ROW EXECUTE FUNCTION prevent_issued_invoice_item_mutation();

-- =========================================================================
-- 2. Append-Only Trigger for Audit Logs
-- =========================================================================

CREATE OR REPLACE FUNCTION prevent_append_only_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only; % is prohibited', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON audit_logs;
CREATE TRIGGER trg_audit_logs_append_only
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

-- =========================================================================
-- 3. Strict Tenant Isolation Row-Level Security (Fail-Closed)
-- Note: Financial & venue tables have NO platform-admin bypass!
-- =========================================================================

DO $$
DECLARE
  tbl TEXT;
  strict_tables TEXT[] := ARRAY[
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
    'venue_inquiries'
  ];
BEGIN
  FOREACH tbl IN ARRAY strict_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I_tenant_isolation ON %I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY %I_tenant_isolation ON %I
        USING (tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid)
        WITH CHECK (tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid);',
      tbl,
      tbl
    );
  END LOOP;
END
$$;

-- tenant_memberships: visible to current tenant, own user (for workspace switcher), or platform admin
ALTER TABLE tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_memberships FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_memberships_select ON tenant_memberships;
DROP POLICY IF EXISTS tenant_memberships_write ON tenant_memberships;
CREATE POLICY tenant_memberships_select ON tenant_memberships
  FOR SELECT
  USING (
    tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
    OR user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );
CREATE POLICY tenant_memberships_write ON tenant_memberships
  FOR ALL
  USING (
    tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

-- tenant_modules & tenant_branches: readable by active tenant / platform admin / own member lookup
ALTER TABLE tenant_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_modules FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_modules_select ON tenant_modules;
DROP POLICY IF EXISTS tenant_modules_write ON tenant_modules;
CREATE POLICY tenant_modules_select ON tenant_modules
  FOR SELECT
  USING (
    tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
    OR EXISTS (
      SELECT 1 FROM tenant_memberships m
      WHERE m.tenant_id = tenant_modules.tenant_id
        AND m.user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        AND m.is_active = TRUE
    )
  );
CREATE POLICY tenant_modules_write ON tenant_modules
  FOR ALL
  USING (current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

ALTER TABLE tenant_branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_branches FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_branches_isolation ON tenant_branches;
CREATE POLICY tenant_branches_isolation ON tenant_branches
  USING (
    tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

-- support_access_grants: visible to tenant or platform admin
ALTER TABLE support_access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_access_grants FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS support_access_grants_isolation ON support_access_grants;
CREATE POLICY support_access_grants_isolation ON support_access_grants
  USING (
    tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

-- audit_logs: append by tenant or platform admin; read only own tenant (platform admin sees platform logs)
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS audit_logs_select ON audit_logs;
DROP POLICY IF EXISTS audit_logs_insert ON audit_logs;
CREATE POLICY audit_logs_select ON audit_logs
  FOR SELECT
  USING (
    (tenant_id IS NOT NULL AND tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    OR (tenant_id IS NULL AND current_setting('app.is_platform_admin', true) = 'true')
  );
CREATE POLICY audit_logs_insert ON audit_logs
  FOR INSERT
  WITH CHECK (
    (tenant_id IS NOT NULL AND tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    OR current_setting('app.is_platform_admin', true) = 'true'
  );

-- =========================================================================
-- 4. Explicit Least-Privilege Grants for Runtime Role dx_app_user
-- =========================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dx_app_user') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM dx_app_user;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO dx_app_user;
    -- Audit logs are strictly append-only at grant level as well as trigger level
    REVOKE UPDATE, DELETE ON audit_logs FROM dx_app_user;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO dx_app_user;
  END IF;
END
$$;
