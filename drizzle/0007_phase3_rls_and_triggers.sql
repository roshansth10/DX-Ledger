-- DX Ledger — Migration 0007: Phase 3 RLS, Append-Only History & Grants

-- =========================================================================
-- 1. Append-Only Trigger on venue_booking_history
-- =========================================================================
DROP TRIGGER IF EXISTS trg_venue_booking_history_append_only ON venue_booking_history;
CREATE TRIGGER trg_venue_booking_history_append_only
  BEFORE UPDATE OR DELETE ON venue_booking_history
  FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

-- =========================================================================
-- 2. Strict Fail-Closed RLS (NO FORCE so dx_migrator can pg_dump cleanly)
-- =========================================================================
DO $$
DECLARE
  tbl TEXT;
  p3_tables TEXT[] := ARRAY[
    'venue_shift_configs',
    'venue_hall_allocations',
    'venue_booking_history',
    'venue_payment_milestones',
    'venue_lagan_dates',
    'venue_menu_items',
    'venue_packages',
    'venue_package_versions',
    'venue_beos',
    'venue_settlements',
    'venue_expense_allocations',
    'in_app_notifications',
    'notification_preferences'
  ];
BEGIN
  FOREACH tbl IN ARRAY p3_tables LOOP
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
-- 3. Least-Privilege Grants for Runtime Role dx_app_user
-- =========================================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dx_app_user') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      venue_shift_configs,
      venue_hall_allocations,
      venue_payment_milestones,
      venue_lagan_dates,
      venue_menu_items,
      venue_packages,
      venue_package_versions,
      venue_beos,
      venue_settlements,
      venue_expense_allocations,
      in_app_notifications,
      notification_preferences
    TO dx_app_user;

    GRANT SELECT, INSERT ON venue_booking_history TO dx_app_user;
    REVOKE UPDATE, DELETE ON venue_booking_history FROM dx_app_user;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO dx_app_user;
  END IF;
END
$$;
