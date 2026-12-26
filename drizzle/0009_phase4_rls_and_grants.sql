-- DX Ledger — Migration 0009: Phase 4 RLS & Least-Privilege Grants

-- =========================================================================
-- 1. Strict Fail-Closed RLS (NO FORCE so dx_migrator can pg_dump cleanly)
-- =========================================================================
DO $$
DECLARE
  tbl TEXT;
  p4_tables TEXT[] := ARRAY[
    'venue_websites',
    'venue_gallery_items',
    'venue_media_assets'
  ];
BEGIN
  FOREACH tbl IN ARRAY p4_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I NO FORCE ROW LEVEL SECURITY;', tbl);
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

-- =========================================================================
-- 2. Least-Privilege Grants for Runtime Role dx_app_user
-- =========================================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dx_app_user') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      venue_websites,
      venue_gallery_items,
      venue_media_assets,
      public_rate_limits
    TO dx_app_user;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO dx_app_user;
  END IF;
END
$$;
