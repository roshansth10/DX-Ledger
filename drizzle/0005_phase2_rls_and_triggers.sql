-- DX Ledger — Migration 0005: Phase 2 Immutability, Allocation Guards, RLS & Grants

-- =========================================================================
-- 1. Immutability Triggers for Credit Notes & Debit Notes
-- =========================================================================

DROP TRIGGER IF EXISTS trg_credit_notes_immutable ON credit_notes;
CREATE TRIGGER trg_credit_notes_immutable
  BEFORE UPDATE OR DELETE ON credit_notes
  FOR EACH ROW EXECUTE FUNCTION prevent_finalized_document_mutation();

CREATE OR REPLACE FUNCTION prevent_issued_credit_note_item_mutation()
RETURNS trigger AS $$
DECLARE
  parent_status TEXT;
  target_id UUID;
BEGIN
  target_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.credit_note_id ELSE NEW.credit_note_id END;
  SELECT status INTO parent_status FROM credit_notes WHERE id = target_id;
  IF parent_status = 'ISSUED' THEN
    RAISE EXCEPTION 'Line items of issued credit note (%) cannot be modified or deleted', target_id
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_credit_note_items_immutable ON credit_note_items;
CREATE TRIGGER trg_credit_note_items_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON credit_note_items
  FOR EACH ROW EXECUTE FUNCTION prevent_issued_credit_note_item_mutation();

DROP TRIGGER IF EXISTS trg_debit_notes_immutable ON debit_notes;
CREATE TRIGGER trg_debit_notes_immutable
  BEFORE UPDATE OR DELETE ON debit_notes
  FOR EACH ROW EXECUTE FUNCTION prevent_finalized_document_mutation();

CREATE OR REPLACE FUNCTION prevent_issued_debit_note_item_mutation()
RETURNS trigger AS $$
DECLARE
  parent_status TEXT;
  target_id UUID;
BEGIN
  target_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.debit_note_id ELSE NEW.debit_note_id END;
  SELECT status INTO parent_status FROM debit_notes WHERE id = target_id;
  IF parent_status = 'ISSUED' THEN
    RAISE EXCEPTION 'Line items of issued debit note (%) cannot be modified or deleted', target_id
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_debit_note_items_immutable ON debit_note_items;
CREATE TRIGGER trg_debit_note_items_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON debit_note_items
  FOR EACH ROW EXECUTE FUNCTION prevent_issued_debit_note_item_mutation();

-- =========================================================================
-- 2. Append-Only Trigger on document_print_logs
-- =========================================================================

DROP TRIGGER IF EXISTS trg_print_logs_append_only ON document_print_logs;
CREATE TRIGGER trg_print_logs_append_only
  BEFORE UPDATE OR DELETE ON document_print_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

-- =========================================================================
-- 3. Row-Locked Payment Allocation Over-Spend Guard
-- =========================================================================

CREATE OR REPLACE FUNCTION check_payment_allocation_limit()
RETURNS trigger AS $$
DECLARE
  pay_rec RECORD;
  total_allocated BIGINT;
BEGIN
  -- Reversing an existing allocation is always allowed
  IF NEW.reversed_at IS NOT NULL THEN
    RETURN NEW;
  END IF;

  -- Lock parent payment row to serialize concurrent allocations
  SELECT amount_paisa, ledger_type, cheque_status, reversed_at
  INTO pay_rec
  FROM payments
  WHERE id = NEW.payment_id AND tenant_id = NEW.tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent payment (%) not found', NEW.payment_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF pay_rec.reversed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot allocate from a reversed payment (%)' , NEW.payment_id
      USING ERRCODE = 'check_violation';
  END IF;

  IF pay_rec.cheque_status = 'BOUNCED' THEN
    RAISE EXCEPTION 'Cannot allocate from a bounced cheque payment (%)', NEW.payment_id
      USING ERRCODE = 'check_violation';
  END IF;

  IF pay_rec.ledger_type IN ('SECURITY_DEPOSIT', 'REFUND') THEN
    RAISE EXCEPTION 'Payment of ledger type % cannot be allocated directly to an invoice', pay_rec.ledger_type
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT COALESCE(SUM(allocated_paisa), 0)
  INTO total_allocated
  FROM payment_allocations
  WHERE payment_id = NEW.payment_id
    AND tenant_id = NEW.tenant_id
    AND reversed_at IS NULL
    AND (TG_OP <> 'UPDATE' OR id <> NEW.id);

  IF (total_allocated + NEW.allocated_paisa) > pay_rec.amount_paisa THEN
    RAISE EXCEPTION 'Allocation exceeds available payment balance (payment=%, allocated=%, requested=%)',
      pay_rec.amount_paisa, total_allocated, NEW.allocated_paisa
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_payment_allocations_limit ON payment_allocations;
CREATE TRIGGER trg_payment_allocations_limit
  BEFORE INSERT OR UPDATE ON payment_allocations
  FOR EACH ROW EXECUTE FUNCTION check_payment_allocation_limit();

-- =========================================================================
-- 4. Strict Fail-Closed RLS Policies (NO FORCE so dx_migrator can pg_dump)
-- =========================================================================

DO $$
DECLARE
  tbl TEXT;
  p2_tables TEXT[] := ARRAY[
    'catalog_items',
    'document_print_logs',
    'quotations',
    'quotation_items',
    'credit_notes',
    'credit_note_items',
    'debit_notes',
    'debit_note_items',
    'vendors',
    'purchases',
    'purchase_items',
    'vendor_payments',
    'expense_categories',
    'daybook_sessions'
  ];
BEGIN
  FOREACH tbl IN ARRAY p2_tables LOOP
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
-- 5. Least-Privilege Grants for Runtime Role dx_app_user
-- =========================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dx_app_user') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      catalog_items,
      quotations,
      quotation_items,
      credit_notes,
      credit_note_items,
      debit_notes,
      debit_note_items,
      vendors,
      purchases,
      purchase_items,
      vendor_payments,
      expense_categories,
      daybook_sessions
    TO dx_app_user;

    GRANT SELECT, INSERT ON document_print_logs TO dx_app_user;
    REVOKE UPDATE, DELETE ON document_print_logs FROM dx_app_user;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO dx_app_user;
  END IF;
END
$$;
