-- DX Ledger — Migration 0004: Phase 2 Universal Billing Schema (Additive Only)
-- Never alters or drops Phase 1 data. All monetary fields are integer paisa (BIGINT).

-- =========================================================================
-- 1. Additive Column Extensions on Existing Phase 1 Tables
-- =========================================================================

ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS opening_balance_paisa BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS opening_balance_date DATE,
  ADD COLUMN IF NOT EXISTS opening_balance_note TEXT,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS pricing_mode TEXT NOT NULL DEFAULT 'TAX_EXCLUSIVE'
    CHECK (pricing_mode IN ('TAX_EXCLUSIVE', 'TAX_INCLUSIVE')),
  ADD COLUMN IF NOT EXISTS invoice_discount_type TEXT NOT NULL DEFAULT 'FIXED'
    CHECK (invoice_discount_type IN ('FIXED', 'PERCENT')),
  ADD COLUMN IF NOT EXISTS invoice_discount_value BIGINT NOT NULL DEFAULT 0 CHECK (invoice_discount_value >= 0),
  ADD COLUMN IF NOT EXISTS prior_taxed_advance_base_paisa BIGINT NOT NULL DEFAULT 0 CHECK (prior_taxed_advance_base_paisa >= 0),
  ADD COLUMN IF NOT EXISTS reference_code TEXT,
  ADD COLUMN IF NOT EXISTS source_quotation_id UUID;

ALTER TABLE invoice_items
  ADD COLUMN IF NOT EXISTS catalog_item_id UUID,
  ADD COLUMN IF NOT EXISTS line_discount_type TEXT NOT NULL DEFAULT 'FIXED'
    CHECK (line_discount_type IN ('FIXED', 'PERCENT')),
  ADD COLUMN IF NOT EXISTS line_discount_value BIGINT NOT NULL DEFAULT 0 CHECK (line_discount_value >= 0);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'payments'::regclass AND conname = 'payments_method_check'
  ) THEN
    ALTER TABLE payments DROP CONSTRAINT payments_method_check;
  END IF;
END
$$;

ALTER TABLE payments
  ADD CONSTRAINT payments_method_check CHECK (
    method IN ('CASH', 'BANK_TRANSFER', 'FONEPAY_QR', 'ESEWA', 'KHALTI', 'CARD', 'CHEQUE', 'OTHER')
  );

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS other_method_label TEXT,
  ADD COLUMN IF NOT EXISTS tax_already_accounted BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS tax_base_paisa BIGINT NOT NULL DEFAULT 0 CHECK (tax_base_paisa >= 0),
  ADD COLUMN IF NOT EXISTS tax_vat_paisa BIGINT NOT NULL DEFAULT 0 CHECK (tax_vat_paisa >= 0),
  ADD COLUMN IF NOT EXISTS reversed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reversal_reason TEXT,
  ADD COLUMN IF NOT EXISTS reversed_by UUID REFERENCES users(id);

ALTER TABLE expenses
  ADD COLUMN IF NOT EXISTS vendor_id UUID,
  ADD COLUMN IF NOT EXISTS category_id UUID,
  ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'APPROVED'
    CHECK (approval_status IN ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED')),
  ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'PAID'
    CHECK (payment_status IN ('UNPAID', 'PARTIAL', 'PAID')),
  ADD COLUMN IF NOT EXISTS attachment_path TEXT;

-- =========================================================================
-- 2. Products & Services Catalogue
-- =========================================================================

CREATE TABLE IF NOT EXISTS catalog_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  sku TEXT,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  item_type TEXT NOT NULL DEFAULT 'SERVICE'
    CHECK (item_type IN ('PRODUCT', 'SERVICE', 'PACKAGE', 'ADDON')),
  unit TEXT NOT NULL DEFAULT 'Unit',
  selling_price_paisa BIGINT NOT NULL DEFAULT 0 CHECK (selling_price_paisa >= 0),
  purchase_cost_paisa BIGINT CHECK (purchase_cost_paisa IS NULL OR purchase_cost_paisa >= 0),
  tax_class TEXT NOT NULL DEFAULT 'TAXABLE_13'
    CHECK (tax_class IN ('TAXABLE_13', 'EXEMPT', 'NON_VAT')),
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_catalog_items_tenant ON catalog_items(tenant_id, is_active, name);

-- =========================================================================
-- 3. Print / Reprint Request Logs (Append-Only)
-- =========================================================================

CREATE TABLE IF NOT EXISTS document_print_logs (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  document_type TEXT NOT NULL
    CHECK (document_type IN ('INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE', 'RECEIPT', 'QUOTATION')),
  document_id UUID NOT NULL,
  copy_number INT NOT NULL CHECK (copy_number >= 1),
  copy_label TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('A4', 'THERMAL_80MM')),
  requested_by UUID NOT NULL REFERENCES users(id),
  ip_address INET,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, document_type, document_id, copy_number)
);

CREATE INDEX IF NOT EXISTS idx_print_logs_doc
  ON document_print_logs(tenant_id, document_type, document_id, copy_number DESC);

-- =========================================================================
-- 4. Quotations & Estimates (Single-Conversion Guard)
-- =========================================================================

CREATE TABLE IF NOT EXISTS quotations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  branch_id UUID NOT NULL,
  fiscal_year_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  quote_number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CONVERTED')),
  pricing_mode TEXT NOT NULL DEFAULT 'TAX_EXCLUSIVE'
    CHECK (pricing_mode IN ('TAX_EXCLUSIVE', 'TAX_INCLUSIVE')),
  quote_date_bs CHAR(10) NOT NULL,
  quote_date_ad DATE NOT NULL,
  valid_until_ad DATE,
  invoice_discount_type TEXT NOT NULL DEFAULT 'FIXED'
    CHECK (invoice_discount_type IN ('FIXED', 'PERCENT')),
  invoice_discount_value BIGINT NOT NULL DEFAULT 0 CHECK (invoice_discount_value >= 0),
  subtotal_paisa BIGINT NOT NULL CHECK (subtotal_paisa >= 0),
  discount_paisa BIGINT NOT NULL DEFAULT 0 CHECK (discount_paisa >= 0),
  taxable_paisa BIGINT NOT NULL CHECK (taxable_paisa >= 0),
  exempt_paisa BIGINT NOT NULL DEFAULT 0 CHECK (exempt_paisa >= 0),
  vat_paisa BIGINT NOT NULL DEFAULT 0 CHECK (vat_paisa >= 0),
  grand_total_paisa BIGINT NOT NULL CHECK (grand_total_paisa >= 0),
  terms TEXT,
  notes TEXT,
  converted_invoice_id UUID UNIQUE,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, quote_number),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES tenant_branches(tenant_id, id),
  FOREIGN KEY (tenant_id, fiscal_year_id) REFERENCES fiscal_years(tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id),
  FOREIGN KEY (tenant_id, converted_invoice_id) REFERENCES invoices(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS quotation_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  quotation_id UUID NOT NULL,
  catalog_item_id UUID,
  sort_order INT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  unit TEXT NOT NULL DEFAULT 'Unit',
  quantity_milli BIGINT NOT NULL CHECK (quantity_milli > 0),
  rate_paisa BIGINT NOT NULL CHECK (rate_paisa >= 0),
  line_discount_type TEXT NOT NULL DEFAULT 'FIXED'
    CHECK (line_discount_type IN ('FIXED', 'PERCENT')),
  line_discount_value BIGINT NOT NULL DEFAULT 0 CHECK (line_discount_value >= 0),
  line_discount_paisa BIGINT NOT NULL DEFAULT 0 CHECK (line_discount_paisa >= 0),
  tax_class TEXT NOT NULL CHECK (tax_class IN ('TAXABLE_13', 'EXEMPT', 'NON_VAT')),
  line_subtotal_paisa BIGINT NOT NULL,
  line_vat_paisa BIGINT NOT NULL,
  line_total_paisa BIGINT NOT NULL,
  FOREIGN KEY (tenant_id, quotation_id) REFERENCES quotations(tenant_id, id) ON DELETE CASCADE
);

-- =========================================================================
-- 5. Credit Notes & Debit Notes (Immutable Once ISSUED)
-- =========================================================================

CREATE TABLE IF NOT EXISTS credit_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  branch_id UUID NOT NULL,
  fiscal_year_id UUID NOT NULL,
  original_invoice_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ISSUED')),
  compliance_mode TEXT NOT NULL DEFAULT 'DEMO'
    CHECK (compliance_mode IN ('DEMO', 'INTERNAL', 'IRD_LIVE')),
  series_code TEXT,
  sequence_number BIGINT,
  note_number TEXT,
  note_date_bs CHAR(10) NOT NULL,
  note_date_ad DATE NOT NULL,
  reason TEXT NOT NULL,
  subtotal_paisa BIGINT NOT NULL CHECK (subtotal_paisa >= 0),
  taxable_paisa BIGINT NOT NULL CHECK (taxable_paisa >= 0),
  exempt_paisa BIGINT NOT NULL DEFAULT 0 CHECK (exempt_paisa >= 0),
  vat_paisa BIGINT NOT NULL DEFAULT 0 CHECK (vat_paisa >= 0),
  grand_total_paisa BIGINT NOT NULL CHECK (grand_total_paisa >= 0),
  amount_in_words TEXT NOT NULL,
  approved_by UUID REFERENCES users(id),
  issued_at TIMESTAMPTZ,
  issued_by UUID REFERENCES users(id),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, fiscal_year_id, series_code, sequence_number),
  CHECK (status = 'DRAFT' OR (note_number IS NOT NULL AND issued_at IS NOT NULL AND issued_by IS NOT NULL)),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES tenant_branches(tenant_id, id),
  FOREIGN KEY (tenant_id, fiscal_year_id) REFERENCES fiscal_years(tenant_id, id),
  FOREIGN KEY (tenant_id, original_invoice_id) REFERENCES invoices(tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS credit_note_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  credit_note_id UUID NOT NULL,
  sort_order INT NOT NULL,
  title TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'Unit',
  quantity_milli BIGINT NOT NULL CHECK (quantity_milli > 0),
  rate_paisa BIGINT NOT NULL CHECK (rate_paisa >= 0),
  tax_class TEXT NOT NULL CHECK (tax_class IN ('TAXABLE_13', 'EXEMPT', 'NON_VAT')),
  tax_rate_bps INT NOT NULL CHECK (tax_rate_bps BETWEEN 0 AND 10000),
  line_subtotal_paisa BIGINT NOT NULL,
  line_vat_paisa BIGINT NOT NULL,
  line_total_paisa BIGINT NOT NULL,
  FOREIGN KEY (tenant_id, credit_note_id) REFERENCES credit_notes(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS debit_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  branch_id UUID NOT NULL,
  fiscal_year_id UUID NOT NULL,
  original_invoice_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ISSUED')),
  compliance_mode TEXT NOT NULL DEFAULT 'DEMO'
    CHECK (compliance_mode IN ('DEMO', 'INTERNAL', 'IRD_LIVE')),
  series_code TEXT,
  sequence_number BIGINT,
  note_number TEXT,
  note_date_bs CHAR(10) NOT NULL,
  note_date_ad DATE NOT NULL,
  reason TEXT NOT NULL,
  subtotal_paisa BIGINT NOT NULL CHECK (subtotal_paisa >= 0),
  taxable_paisa BIGINT NOT NULL CHECK (taxable_paisa >= 0),
  exempt_paisa BIGINT NOT NULL DEFAULT 0 CHECK (exempt_paisa >= 0),
  vat_paisa BIGINT NOT NULL DEFAULT 0 CHECK (vat_paisa >= 0),
  grand_total_paisa BIGINT NOT NULL CHECK (grand_total_paisa >= 0),
  amount_in_words TEXT NOT NULL,
  approved_by UUID REFERENCES users(id),
  issued_at TIMESTAMPTZ,
  issued_by UUID REFERENCES users(id),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, fiscal_year_id, series_code, sequence_number),
  CHECK (status = 'DRAFT' OR (note_number IS NOT NULL AND issued_at IS NOT NULL AND issued_by IS NOT NULL)),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES tenant_branches(tenant_id, id),
  FOREIGN KEY (tenant_id, fiscal_year_id) REFERENCES fiscal_years(tenant_id, id),
  FOREIGN KEY (tenant_id, original_invoice_id) REFERENCES invoices(tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS debit_note_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  debit_note_id UUID NOT NULL,
  sort_order INT NOT NULL,
  title TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'Unit',
  quantity_milli BIGINT NOT NULL CHECK (quantity_milli > 0),
  rate_paisa BIGINT NOT NULL CHECK (rate_paisa >= 0),
  tax_class TEXT NOT NULL CHECK (tax_class IN ('TAXABLE_13', 'EXEMPT', 'NON_VAT')),
  tax_rate_bps INT NOT NULL CHECK (tax_rate_bps BETWEEN 0 AND 10000),
  line_subtotal_paisa BIGINT NOT NULL,
  line_vat_paisa BIGINT NOT NULL,
  line_total_paisa BIGINT NOT NULL,
  FOREIGN KEY (tenant_id, debit_note_id) REFERENCES debit_notes(tenant_id, id)
);

-- =========================================================================
-- 6. Vendors, Purchases, Vendor Payments & Expense Categories
-- =========================================================================

CREATE TABLE IF NOT EXISTS vendors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  code TEXT,
  name TEXT NOT NULL,
  contact_person TEXT,
  phone TEXT,
  email TEXT,
  address TEXT,
  pan_vat_number TEXT,
  payment_terms_days INT NOT NULL DEFAULT 15,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  branch_id UUID NOT NULL,
  fiscal_year_id UUID NOT NULL,
  vendor_id UUID NOT NULL,
  supplier_invoice_no TEXT NOT NULL,
  purchase_date_bs CHAR(10) NOT NULL,
  purchase_date_ad DATE NOT NULL,
  due_date_ad DATE,
  subtotal_paisa BIGINT NOT NULL CHECK (subtotal_paisa >= 0),
  taxable_paisa BIGINT NOT NULL CHECK (taxable_paisa >= 0),
  exempt_paisa BIGINT NOT NULL DEFAULT 0 CHECK (exempt_paisa >= 0),
  vat_paisa BIGINT NOT NULL DEFAULT 0 CHECK (vat_paisa >= 0),
  total_paisa BIGINT NOT NULL CHECK (total_paisa >= 0),
  notes TEXT,
  attachment_path TEXT,
  recorded_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, vendor_id, supplier_invoice_no),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES tenant_branches(tenant_id, id),
  FOREIGN KEY (tenant_id, fiscal_year_id) REFERENCES fiscal_years(tenant_id, id),
  FOREIGN KEY (tenant_id, vendor_id) REFERENCES vendors(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS purchase_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  purchase_id UUID NOT NULL,
  sort_order INT NOT NULL,
  description TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'Unit',
  quantity_milli BIGINT NOT NULL CHECK (quantity_milli > 0),
  rate_paisa BIGINT NOT NULL CHECK (rate_paisa >= 0),
  tax_class TEXT NOT NULL CHECK (tax_class IN ('TAXABLE_13', 'EXEMPT', 'NON_VAT')),
  line_subtotal_paisa BIGINT NOT NULL,
  line_vat_paisa BIGINT NOT NULL,
  line_total_paisa BIGINT NOT NULL,
  FOREIGN KEY (tenant_id, purchase_id) REFERENCES purchases(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS vendor_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  branch_id UUID NOT NULL,
  fiscal_year_id UUID NOT NULL,
  vendor_id UUID NOT NULL,
  purchase_id UUID,
  voucher_number TEXT NOT NULL,
  amount_paisa BIGINT NOT NULL CHECK (amount_paisa > 0),
  method TEXT NOT NULL
    CHECK (method IN ('CASH', 'BANK_TRANSFER', 'FONEPAY_QR', 'ESEWA', 'KHALTI', 'CARD', 'CHEQUE', 'OTHER')),
  payment_date_bs CHAR(10) NOT NULL,
  payment_date_ad DATE NOT NULL,
  reference_no TEXT,
  notes TEXT,
  reversed_at TIMESTAMPTZ,
  reversal_reason TEXT,
  recorded_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, voucher_number),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES tenant_branches(tenant_id, id),
  FOREIGN KEY (tenant_id, fiscal_year_id) REFERENCES fiscal_years(tenant_id, id),
  FOREIGN KEY (tenant_id, vendor_id) REFERENCES vendors(tenant_id, id),
  FOREIGN KEY (tenant_id, purchase_id) REFERENCES purchases(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS expense_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code)
);

-- =========================================================================
-- 7. Daily Cashbook / Daybook Sessions
-- =========================================================================

CREATE TABLE IF NOT EXISTS daybook_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  branch_id UUID NOT NULL,
  register_code TEXT NOT NULL DEFAULT 'MAIN',
  business_date_bs CHAR(10) NOT NULL,
  business_date_ad DATE NOT NULL,
  opening_cash_paisa BIGINT NOT NULL DEFAULT 0,
  cash_sales_paisa BIGINT NOT NULL DEFAULT 0,
  cash_advances_paisa BIGINT NOT NULL DEFAULT 0,
  other_cash_in_paisa BIGINT NOT NULL DEFAULT 0,
  cash_expenses_paisa BIGINT NOT NULL DEFAULT 0,
  cash_refunds_paisa BIGINT NOT NULL DEFAULT 0,
  vendor_cash_paisa BIGINT NOT NULL DEFAULT 0,
  expected_closing_paisa BIGINT NOT NULL DEFAULT 0,
  actual_closing_paisa BIGINT,
  variance_paisa BIGINT,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED', 'APPROVED')),
  closed_by UUID REFERENCES users(id),
  approved_by UUID REFERENCES users(id),
  closed_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, branch_id, register_code, business_date_ad),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES tenant_branches(tenant_id, id)
);
