-- DX Ledger — Migration 0011: Phase 5 RLS & Least-Privilege Grants

-- =========================================================================
-- 1. Strict Fail-Closed RLS (NO FORCE so dx_migrator can pg_dump cleanly)
-- =========================================================================
ALTER TABLE cbms_configurations ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbms_configurations NO FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cbms_configurations_tenant_isolation ON cbms_configurations;
CREATE POLICY cbms_configurations_tenant_isolation ON cbms_configurations
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE cbms_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbms_outbox NO FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cbms_outbox_tenant_isolation ON cbms_outbox;
CREATE POLICY cbms_outbox_tenant_isolation ON cbms_outbox
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE regulatory_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE regulatory_approvals NO FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS regulatory_approvals_select ON regulatory_approvals;
DROP POLICY IF EXISTS regulatory_approvals_insert ON regulatory_approvals;
CREATE POLICY regulatory_approvals_select ON regulatory_approvals
  FOR SELECT
  USING (
    tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
    OR current_setting('app.is_platform_admin', true) = 'true'
  );
CREATE POLICY regulatory_approvals_insert ON regulatory_approvals
  FOR INSERT
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

-- =========================================================================
-- 2. Least-Privilege Grants for Runtime Role dx_app_user
-- =========================================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dx_app_user') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      auth_tokens,
      cbms_configurations,
      cbms_outbox,
      scheduled_job_runs
    TO dx_app_user;
    GRANT SELECT, INSERT ON regulatory_approvals TO dx_app_user;
    REVOKE UPDATE, DELETE ON regulatory_approvals FROM dx_app_user;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO dx_app_user;
  END IF;
END
$$;
