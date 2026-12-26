-- DX Ledger — Migration 0001: Phase 1 Core Schema
-- Requires PostgreSQL 16+ (tested against PostgreSQL 18) with pgcrypto and btree_gist extensions.

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- =========================================================================
-- 1. Platform, Identity & Tenant Configuration
-- =========================================================================

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_platform_admin BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  legal_name TEXT NOT NULL,
  display_name TEXT NOT NULL,
  logo_url TEXT,
  pan_number TEXT,
  vat_registered BOOLEAN NOT NULL DEFAULT FALSE,
  address TEXT,
  phone TEXT,
  email TEXT,
  website TEXT,
  number_format TEXT NOT NULL DEFAULT 'SOUTH_ASIA'
    CHECK (number_format IN ('SOUTH_ASIA', 'INTERNATIONAL')),
  compliance_mode TEXT NOT NULL DEFAULT 'DEMO'
    CHECK (compliance_mode IN ('DEMO', 'INTERNAL', 'IRD_LIVE')),
  advance_tax_policy TEXT NOT NULL DEFAULT 'NON_TAXABLE_DEPOSIT'
    CHECK (advance_tax_policy IN ('NON_TAXABLE_DEPOSIT', 'TAX_INVOICE_ON_ADVANCE')),
  subscription_plan TEXT NOT NULL DEFAULT 'TRIAL',
  status TEXT NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'SUSPENDED', 'ARCHIVED')),
  retention_years INT NOT NULL DEFAULT 6 CHECK (retention_years >= 6),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  active_tenant_id UUID REFERENCES tenants(id),
  token_hash CHAR(64) NOT NULL UNIQUE,
  ip_address INET,
  user_agent TEXT,
  mfa_verified_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id);

CREATE TABLE IF NOT EXISTS user_mfa_totp (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  secret_encrypted BYTEA NOT NULL,
  recovery_codes_hashes JSONB NOT NULL DEFAULT '[]'::jsonb,
  enabled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS login_attempts (
  id BIGSERIAL PRIMARY KEY,
  identifier TEXT NOT NULL,
  ip_address INET,
  succeeded BOOLEAN NOT NULL,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_login_attempts_identifier_time
  ON login_attempts(identifier, attempted_at DESC);
CREATE INDEX IF NOT EXISTS idx_login_attempts_ip_time
  ON login_attempts(ip_address, attempted_at DESC);

CREATE TABLE IF NOT EXISTS tenant_branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  address TEXT,
  phone TEXT,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS tenant_modules (
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  module_key TEXT NOT NULL CHECK (
    module_key IN (
      'core_billing',
      'venue_banquet',
      'public_venue_site',
      'retail_pos',
      'hotel_resort',
      'service_pro'
    )
  ),
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  enabled_at TIMESTAMPTZ,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (tenant_id, module_key)
);

CREATE TABLE IF NOT EXISTS tenant_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  user_id UUID NOT NULL REFERENCES users(id),
  branch_id UUID,
  role TEXT NOT NULL CHECK (
    role IN ('OWNER', 'MANAGER', 'CASHIER', 'KITCHEN_EVENT_STAFF')
  ),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES tenant_branches(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS support_access_grants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  platform_admin_user_id UUID NOT NULL REFERENCES users(id),
  approved_by_user_id UUID NOT NULL REFERENCES users(id),
  scope TEXT NOT NULL DEFAULT 'READ_ONLY' CHECK (scope IN ('READ_ONLY', 'DIAGNOSTIC')),
  reason TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS fiscal_years (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  code TEXT NOT NULL,
  bs_start_date CHAR(10) NOT NULL,
  bs_end_date CHAR(10) NOT NULL,
  ad_start_at TIMESTAMPTZ NOT NULL,
  ad_end_at TIMESTAMPTZ NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  is_closed BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS tax_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  rate_bps INT NOT NULL CHECK (rate_bps BETWEEN 0 AND 10000),
  effective_from DATE NOT NULL,
  effective_to DATE,
  UNIQUE (tenant_id, id)
);

-- =========================================================================
-- 2. Audit Logs, Idempotency & Document Sequences
-- =========================================================================

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID REFERENCES tenants(id),
  actor_user_id UUID REFERENCES users(id),
  support_grant_id UUID REFERENCES support_access_grants(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address INET,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant_time ON audit_logs(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  key TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  request_hash CHAR(64) NOT NULL,
  status_code INT,
  response_body JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (tenant_id, key)
);

CREATE TABLE IF NOT EXISTS document_sequences (
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  fiscal_year_id UUID NOT NULL,
  series_code TEXT NOT NULL,
  prefix TEXT NOT NULL,
  next_number BIGINT NOT NULL DEFAULT 1 CHECK (next_number >= 1),
  padding INT NOT NULL DEFAULT 6,
  PRIMARY KEY (tenant_id, fiscal_year_id, series_code),
  FOREIGN KEY (tenant_id, fiscal_year_id) REFERENCES fiscal_years(tenant_id, id)
);

-- =========================================================================
-- 3. Universal Billing Core Tables (Integer Paisa BIGINT)
-- =========================================================================

CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  code TEXT,
  name TEXT NOT NULL,
  customer_type TEXT NOT NULL DEFAULT 'INDIVIDUAL'
    CHECK (customer_type IN ('INDIVIDUAL', 'BUSINESS')),
  pan_vat_number TEXT,
  phone TEXT,
  email TEXT,
  address TEXT,
  credit_limit_paisa BIGINT NOT NULL DEFAULT 0 CHECK (credit_limit_paisa >= 0),
  default_payment_terms_days INT NOT NULL DEFAULT 15,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  branch_id UUID NOT NULL,
  fiscal_year_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ISSUED')),
  compliance_mode TEXT NOT NULL DEFAULT 'DEMO'
    CHECK (compliance_mode IN ('DEMO', 'INTERNAL', 'IRD_LIVE')),
  invoice_type TEXT NOT NULL
    CHECK (invoice_type IN ('TAX_INVOICE', 'PAN_BILL', 'ABBREVIATED')),
  tax_point_mode TEXT NOT NULL
    CHECK (tax_point_mode IN ('FULL_AT_INVOICE', 'VAT_ON_ADVANCE_ALREADY_ACCOUNTED', 'EXEMPT', 'PAN_NON_VAT')),
  series_code TEXT,
  sequence_number BIGINT,
  invoice_number TEXT,
  invoice_date_bs CHAR(10) NOT NULL,
  invoice_date_ad DATE NOT NULL,
  due_date_ad DATE,
  payment_terms TEXT,
  notes TEXT,
  reservation_id UUID,
  subtotal_paisa BIGINT NOT NULL CHECK (subtotal_paisa >= 0),
  discount_paisa BIGINT NOT NULL DEFAULT 0 CHECK (discount_paisa >= 0),
  taxable_paisa BIGINT NOT NULL CHECK (taxable_paisa >= 0),
  exempt_paisa BIGINT NOT NULL DEFAULT 0 CHECK (exempt_paisa >= 0),
  vat_paisa BIGINT NOT NULL DEFAULT 0 CHECK (vat_paisa >= 0),
  prior_taxed_advance_vat_paisa BIGINT NOT NULL DEFAULT 0 CHECK (prior_taxed_advance_vat_paisa >= 0),
  grand_total_paisa BIGINT NOT NULL CHECK (grand_total_paisa >= 0),
  amount_in_words TEXT NOT NULL,
  buyer_snapshot JSONB NOT NULL,
  seller_snapshot JSONB NOT NULL,
  issued_at TIMESTAMPTZ,
  issued_by UUID REFERENCES users(id),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, fiscal_year_id, series_code, sequence_number),
  CHECK (status = 'DRAFT' OR (invoice_number IS NOT NULL AND issued_at IS NOT NULL AND issued_by IS NOT NULL)),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES tenant_branches(tenant_id, id),
  FOREIGN KEY (tenant_id, fiscal_year_id) REFERENCES fiscal_years(tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_invoices_tenant_date ON invoices(tenant_id, invoice_date_ad DESC);

CREATE TABLE IF NOT EXISTS invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  invoice_id UUID NOT NULL,
  sort_order INT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  unit TEXT NOT NULL DEFAULT 'Unit',
  quantity_milli BIGINT NOT NULL CHECK (quantity_milli > 0),
  rate_paisa BIGINT NOT NULL CHECK (rate_paisa >= 0),
  line_discount_paisa BIGINT NOT NULL DEFAULT 0 CHECK (line_discount_paisa >= 0),
  allocated_invoice_discount_paisa BIGINT NOT NULL DEFAULT 0 CHECK (allocated_invoice_discount_paisa >= 0),
  tax_class TEXT NOT NULL CHECK (tax_class IN ('TAXABLE_13', 'EXEMPT', 'NON_VAT')),
  tax_rate_bps INT NOT NULL CHECK (tax_rate_bps BETWEEN 0 AND 10000),
  line_subtotal_paisa BIGINT NOT NULL,
  line_taxable_paisa BIGINT NOT NULL,
  line_vat_paisa BIGINT NOT NULL,
  line_total_paisa BIGINT NOT NULL,
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoices(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  branch_id UUID NOT NULL,
  fiscal_year_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  receipt_number TEXT NOT NULL,
  ledger_type TEXT NOT NULL
    CHECK (ledger_type IN ('RECEIVABLE_PAYMENT', 'CUSTOMER_ADVANCE', 'SECURITY_DEPOSIT', 'REFUND')),
  method TEXT NOT NULL
    CHECK (method IN ('CASH', 'BANK_TRANSFER', 'FONEPAY_QR', 'ESEWA', 'KHALTI', 'CARD', 'CHEQUE')),
  amount_paisa BIGINT NOT NULL CHECK (amount_paisa > 0),
  payment_date_bs CHAR(10) NOT NULL,
  payment_date_ad DATE NOT NULL,
  reference_no TEXT,
  bank_name TEXT,
  cheque_no TEXT,
  cheque_date DATE,
  cheque_status TEXT CHECK (cheque_status IN ('PENDING', 'CLEARED', 'BOUNCED')),
  reservation_id UUID,
  idempotency_key TEXT,
  notes TEXT,
  recorded_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, receipt_number),
  UNIQUE (tenant_id, idempotency_key),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES tenant_branches(tenant_id, id),
  FOREIGN KEY (tenant_id, fiscal_year_id) REFERENCES fiscal_years(tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_payments_tenant_date ON payments(tenant_id, payment_date_ad DESC);

CREATE TABLE IF NOT EXISTS payment_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  payment_id UUID NOT NULL,
  invoice_id UUID NOT NULL,
  allocated_paisa BIGINT NOT NULL CHECK (allocated_paisa > 0),
  allocated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  allocated_by UUID NOT NULL REFERENCES users(id),
  reversed_at TIMESTAMPTZ,
  reversal_reason TEXT,
  FOREIGN KEY (tenant_id, payment_id) REFERENCES payments(tenant_id, id),
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoices(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  branch_id UUID NOT NULL,
  fiscal_year_id UUID NOT NULL,
  vendor_name TEXT,
  reservation_id UUID,
  bill_number TEXT,
  expense_date_bs CHAR(10) NOT NULL,
  expense_date_ad DATE NOT NULL,
  due_date_ad DATE,
  cost_category TEXT NOT NULL CHECK (
    cost_category IN (
      'FOOD',
      'FLOWERS',
      'DECORATION',
      'GAS_FUEL',
      'FREELANCE_WORKERS',
      'EVENT_STAFF',
      'SOUND_LIGHTING',
      'UTILITIES',
      'OVERHEAD',
      'OTHER'
    )
  ),
  is_direct_event_cost BOOLEAN NOT NULL DEFAULT FALSE,
  subtotal_paisa BIGINT NOT NULL CHECK (subtotal_paisa >= 0),
  vat_paisa BIGINT NOT NULL DEFAULT 0 CHECK (vat_paisa >= 0),
  total_paisa BIGINT NOT NULL CHECK (total_paisa >= 0),
  payment_method TEXT,
  notes TEXT,
  recorded_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES tenant_branches(tenant_id, id),
  FOREIGN KEY (tenant_id, fiscal_year_id) REFERENCES fiscal_years(tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_expenses_tenant_date ON expenses(tenant_id, expense_date_ad DESC);

-- =========================================================================
-- 4. Venue & Banquet Module Foundation Tables (Gated by venue_banquet)
-- =========================================================================

CREATE TABLE IF NOT EXISTS venue_halls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  branch_id UUID NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  min_capacity INT NOT NULL CHECK (min_capacity >= 1),
  max_capacity INT NOT NULL CHECK (max_capacity >= min_capacity),
  base_rent_paisa BIGINT NOT NULL DEFAULT 0 CHECK (base_rent_paisa >= 0),
  default_per_plate_paisa BIGINT NOT NULL DEFAULT 0 CHECK (default_per_plate_paisa >= 0),
  ac_charge_paisa BIGINT NOT NULL DEFAULT 0 CHECK (ac_charge_paisa >= 0),
  generator_charge_paisa BIGINT NOT NULL DEFAULT 0 CHECK (generator_charge_paisa >= 0),
  parking_info TEXT,
  facilities JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES tenant_branches(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS venue_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  branch_id UUID NOT NULL,
  hall_id UUID NOT NULL,
  booking_code TEXT NOT NULL,
  customer_id UUID,
  event_title TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (
    event_type IN ('WEDDING', 'RECEPTION', 'CORPORATE', 'ENGAGEMENT', 'BIRTHDAY', 'MAINTENANCE', 'OTHER')
  ),
  event_date_bs CHAR(10) NOT NULL,
  event_date_ad DATE NOT NULL,
  shift_type TEXT NOT NULL CHECK (
    shift_type IN ('MORNING', 'DAY', 'EVENING', 'FULL_DAY', 'CUSTOM')
  ),
  event_range TSTZRANGE NOT NULL,
  status TEXT NOT NULL CHECK (
    status IN ('TENTATIVE_HOLD', 'CONFIRMED', 'MAINTENANCE_BLOCK', 'COMPLETED', 'CANCELLED', 'EXPIRED_HOLD')
  ),
  hold_expires_at TIMESTAMPTZ,
  guaranteed_guests INT,
  buffer_guests INT NOT NULL DEFAULT 0,
  assigned_manager_id UUID REFERENCES users(id),
  internal_notes TEXT,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, booking_code),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES tenant_branches(tenant_id, id),
  FOREIGN KEY (tenant_id, hall_id) REFERENCES venue_halls(tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id),
  CONSTRAINT venue_reservations_no_overlap
    EXCLUDE USING gist (
      tenant_id WITH =,
      hall_id WITH =,
      event_range WITH &&
    )
    WHERE (status IN ('CONFIRMED', 'TENTATIVE_HOLD', 'MAINTENANCE_BLOCK'))
);

CREATE INDEX IF NOT EXISTS idx_venue_reservations_tenant_date
  ON venue_reservations(tenant_id, event_date_ad);

CREATE TABLE IF NOT EXISTS venue_inquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  branch_id UUID NOT NULL,
  contact_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  event_type TEXT NOT NULL,
  stage TEXT NOT NULL DEFAULT 'INQUIRY' CHECK (
    stage IN ('INQUIRY', 'SITE_VISIT', 'QUOTATION', 'ADVANCE_RECEIVED', 'CONFIRMED', 'COMPLETED', 'CANCELLED')
  ),
  source TEXT NOT NULL CHECK (
    source IN ('WALK_IN', 'PHONE', 'WEBSITE', 'WHATSAPP', 'REFERRAL', 'SOCIAL')
  ),
  preferred_date_bs CHAR(10),
  preferred_date_ad DATE,
  preferred_shift TEXT,
  estimated_guests INT,
  estimated_value_paisa BIGINT,
  assigned_to UUID REFERENCES users(id),
  next_follow_up_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES tenant_branches(tenant_id, id)
);
