-- DX Ledger — Migration 0006: Phase 3 Venue & Banquet Management (Additive)

-- =========================================================================
-- 1. Extend Existing Venue Halls
-- =========================================================================
ALTER TABLE venue_halls
  ADD COLUMN IF NOT EXISTS seating_capacity INT,
  ADD COLUMN IF NOT EXISTS floating_capacity INT,
  ADD COLUMN IF NOT EXISTS min_booking_charge_paisa BIGINT NOT NULL DEFAULT 0 CHECK (min_booking_charge_paisa >= 0),
  ADD COLUMN IF NOT EXISTS parking_capacity INT,
  ADD COLUMN IF NOT EXISTS setup_buffer_minutes INT NOT NULL DEFAULT 60 CHECK (setup_buffer_minutes BETWEEN 0 AND 720),
  ADD COLUMN IF NOT EXISTS cleanup_buffer_minutes INT NOT NULL DEFAULT 60 CHECK (cleanup_buffer_minutes BETWEEN 0 AND 720),
  ADD COLUMN IF NOT EXISTS operational_hours JSONB NOT NULL DEFAULT '{"open":"06:00","close":"23:00"}'::jsonb,
  ADD COLUMN IF NOT EXISTS supported_shifts JSONB NOT NULL DEFAULT '["MORNING","DAY","EVENING","FULL_DAY"]'::jsonb,
  ADD COLUMN IF NOT EXISTS photo_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

-- =========================================================================
-- 2. Configurable Branch Shift Definitions
-- =========================================================================
CREATE TABLE IF NOT EXISTS venue_shift_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  branch_id UUID NOT NULL,
  code TEXT NOT NULL,
  label TEXT NOT NULL,
  start_time TEXT NOT NULL, -- HH:MM in Asia/Kathmandu
  end_time TEXT NOT NULL,   -- HH:MM in Asia/Kathmandu
  spans_next_day BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, branch_id, code),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES tenant_branches(tenant_id, id)
);

-- =========================================================================
-- 3. Extend Existing Venue Reservations (Primary Event Record)
-- =========================================================================
ALTER TABLE venue_reservations
  DROP CONSTRAINT IF EXISTS venue_reservations_status_check,
  DROP CONSTRAINT IF EXISTS venue_reservations_event_type_check,
  DROP CONSTRAINT IF EXISTS venue_reservations_no_overlap;

ALTER TABLE venue_reservations
  ADD CONSTRAINT venue_reservations_status_check CHECK (
    status IN (
      'DRAFT',
      'TENTATIVE_HOLD',
      'CONFIRMED',
      'IN_PROGRESS',
      'MAINTENANCE_BLOCK',
      'COMPLETED',
      'CANCELLED',
      'EXPIRED_HOLD'
    )
  ),
  ADD CONSTRAINT venue_reservations_event_type_check CHECK (
    event_type IN (
      'WEDDING',
      'RECEPTION',
      'ENGAGEMENT',
      'BRATABANDHA',
      'BIRTHDAY',
      'ANNIVERSARY',
      'CORPORATE',
      'CONFERENCE',
      'SEMINAR',
      'MAINTENANCE',
      'OTHER'
    )
  );

ALTER TABLE venue_reservations
  ADD COLUMN IF NOT EXISTS blocked_range TSTZRANGE,
  ADD COLUMN IF NOT EXISTS estimated_guests INT,
  ADD COLUMN IF NOT EXISTS actual_guests INT,
  ADD COLUMN IF NOT EXISTS package_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS addons_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS estimated_total_paisa BIGINT NOT NULL DEFAULT 0 CHECK (estimated_total_paisa >= 0),
  ADD COLUMN IF NOT EXISTS quotation_id UUID,
  ADD COLUMN IF NOT EXISTS inquiry_id UUID,
  ADD COLUMN IF NOT EXISTS customer_notes TEXT,
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_by UUID REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS rescheduled_from_range TSTZRANGE,
  ADD COLUMN IF NOT EXISTS settlement_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (settlement_status IN ('PENDING', 'IN_PROGRESS', 'SETTLED')),
  ADD COLUMN IF NOT EXISTS settled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS settlement_idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS event_timeline JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS checklist JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS team_assignments JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Backfill blocked_range safely for existing seeded reservations
UPDATE venue_reservations SET blocked_range = event_range WHERE blocked_range IS NULL;

ALTER TABLE venue_reservations ALTER COLUMN blocked_range SET NOT NULL;

ALTER TABLE venue_reservations
  ADD CONSTRAINT venue_reservations_no_overlap
    EXCLUDE USING gist (
      tenant_id WITH =,
      hall_id WITH =,
      blocked_range WITH &&
    )
    WHERE (status IN ('CONFIRMED', 'TENTATIVE_HOLD', 'IN_PROGRESS', 'MAINTENANCE_BLOCK'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_venue_res_settlement_idem
  ON venue_reservations(tenant_id, settlement_idempotency_key)
  WHERE settlement_idempotency_key IS NOT NULL;

-- =========================================================================
-- 4. Multi-Hall Atomic Allocations (GiST Overlap Guard Across Every Hall)
-- =========================================================================
CREATE TABLE IF NOT EXISTS venue_hall_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  reservation_id UUID NOT NULL,
  hall_id UUID NOT NULL,
  event_range TSTZRANGE NOT NULL,
  blocked_range TSTZRANGE NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, reservation_id, hall_id),
  FOREIGN KEY (tenant_id, reservation_id) REFERENCES venue_reservations(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, hall_id) REFERENCES venue_halls(tenant_id, id),
  CONSTRAINT venue_hall_allocations_no_overlap
    EXCLUDE USING gist (
      tenant_id WITH =,
      hall_id WITH =,
      blocked_range WITH &&
    )
    WHERE (is_active = TRUE)
);

-- Backfill existing reservations into venue_hall_allocations
INSERT INTO venue_hall_allocations (tenant_id, reservation_id, hall_id, event_range, blocked_range, is_active)
SELECT
  tenant_id,
  id,
  hall_id,
  event_range,
  blocked_range,
  status IN ('CONFIRMED', 'TENTATIVE_HOLD', 'IN_PROGRESS', 'MAINTENANCE_BLOCK')
FROM venue_reservations
ON CONFLICT (tenant_id, reservation_id, hall_id) DO NOTHING;

-- =========================================================================
-- 5. Append-Only Booking Change History
-- =========================================================================
CREATE TABLE IF NOT EXISTS venue_booking_history (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  reservation_id UUID NOT NULL,
  action TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT,
  actor_user_id UUID REFERENCES users(id),
  reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, reservation_id) REFERENCES venue_reservations(tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_venue_booking_history_res
  ON venue_booking_history(tenant_id, reservation_id, created_at DESC);

-- =========================================================================
-- 6. Booking Payment Milestones (Linked to Existing Phase 2 Payments Ledger)
-- =========================================================================
CREATE TABLE IF NOT EXISTS venue_payment_milestones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  reservation_id UUID NOT NULL,
  sort_order INT NOT NULL DEFAULT 1,
  title TEXT NOT NULL,
  milestone_type TEXT NOT NULL CHECK (milestone_type IN ('PERCENT', 'FIXED')),
  percent_bps INT CHECK (percent_bps BETWEEN 0 AND 10000),
  amount_paisa BIGINT NOT NULL CHECK (amount_paisa >= 0),
  due_date_ad DATE,
  due_date_bs CHAR(10),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, reservation_id) REFERENCES venue_reservations(tenant_id, id) ON DELETE CASCADE
);

-- =========================================================================
-- 7. Manually Configured Auspicious Lagan Date Annotations
-- =========================================================================
CREATE TABLE IF NOT EXISTS venue_lagan_dates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  date_bs CHAR(10) NOT NULL,
  date_ad DATE NOT NULL,
  label TEXT NOT NULL,
  notes TEXT,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, date_ad)
);

-- =========================================================================
-- 8. Extend Existing Inquiries (CRM Pipeline)
-- =========================================================================
ALTER TABLE venue_inquiries
  DROP CONSTRAINT IF EXISTS venue_inquiries_stage_check;

ALTER TABLE venue_inquiries
  ADD CONSTRAINT venue_inquiries_stage_check CHECK (
    stage IN (
      'INQUIRY',
      'SITE_VISIT',
      'QUOTATION',
      'QUOTED',
      'NEGOTIATION',
      'ADVANCE_RECEIVED',
      'CONFIRMED',
      'COMPLETED',
      'LOST',
      'CANCELLED'
    )
  );

ALTER TABLE venue_inquiries
  ADD COLUMN IF NOT EXISTS customer_id UUID,
  ADD COLUMN IF NOT EXISTS interested_hall_id UUID,
  ADD COLUMN IF NOT EXISTS alt_dates_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS budget_min_paisa BIGINT,
  ADD COLUMN IF NOT EXISTS budget_max_paisa BIGINT,
  ADD COLUMN IF NOT EXISTS site_visit_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS lost_reason TEXT,
  ADD COLUMN IF NOT EXISTS activity_log JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS converted_quotation_id UUID,
  ADD COLUMN IF NOT EXISTS converted_reservation_id UUID,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- =========================================================================
-- 9. Menu Catalogue & Versioned Packages
-- =========================================================================
CREATE TABLE IF NOT EXISTS venue_menu_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (
    category IN (
      'WELCOME_DRINK',
      'VEG_STARTER',
      'NON_VEG_STARTER',
      'MAIN_COURSE',
      'RICE_BREAD',
      'SALAD',
      'DESSERT',
      'BEVERAGE',
      'LIVE_COUNTER',
      'CUSTOM'
    )
  ),
  description TEXT,
  is_veg BOOLEAN NOT NULL DEFAULT TRUE,
  dietary_notes TEXT,
  allergens TEXT,
  estimated_cost_paisa BIGINT CHECK (estimated_cost_paisa IS NULL OR estimated_cost_paisa >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS venue_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  code TEXT NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('SILVER', 'GOLD', 'PLATINUM', 'CUSTOM')),
  name TEXT NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  current_version_no INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS venue_package_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  package_id UUID NOT NULL,
  version_no INT NOT NULL,
  per_plate_price_paisa BIGINT NOT NULL CHECK (per_plate_price_paisa >= 0),
  min_guests INT NOT NULL DEFAULT 50 CHECK (min_guests >= 1),
  included_menu_item_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  included_menu_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  allowed_substitutions TEXT,
  included_services JSONB NOT NULL DEFAULT '[]'::jsonb,
  surcharges_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  effective_from DATE NOT NULL,
  notes TEXT,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, package_id, version_no),
  FOREIGN KEY (tenant_id, package_id) REFERENCES venue_packages(tenant_id, id) ON DELETE CASCADE
);

-- =========================================================================
-- 10. Banquet Event Orders (BEO) — Zero Financial Fields Exposed to Kitchen
-- =========================================================================
CREATE TABLE IF NOT EXISTS venue_beos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  reservation_id UUID NOT NULL,
  beo_number TEXT NOT NULL,
  version_no INT NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'APPROVED', 'SUPERSEDED')),
  guaranteed_guests INT NOT NULL DEFAULT 0,
  buffer_guests INT NOT NULL DEFAULT 0,
  veg_count INT NOT NULL DEFAULT 0,
  non_veg_count INT NOT NULL DEFAULT 0,
  menu_sections JSONB NOT NULL DEFAULT '[]'::jsonb,
  food_prep_notes TEXT,
  dietary_notes TEXT,
  decoration_notes TEXT,
  seating_arrangement TEXT,
  service_timings JSONB NOT NULL DEFAULT '[]'::jsonb,
  floor_notes TEXT,
  management_notes TEXT,
  operational_checklist JSONB NOT NULL DEFAULT '[]'::jsonb,
  special_requirements TEXT,
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, beo_number, version_no),
  FOREIGN KEY (tenant_id, reservation_id) REFERENCES venue_reservations(tenant_id, id)
);

-- =========================================================================
-- 11. Final Event Settlements (Delta Linked to Phase 2 Invoices/Adjustments)
-- =========================================================================
CREATE TABLE IF NOT EXISTS venue_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  reservation_id UUID NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'FINALIZED')),
  agreed_base_paisa BIGINT NOT NULL DEFAULT 0,
  min_guarantee_guests INT NOT NULL DEFAULT 0,
  actual_guests INT NOT NULL DEFAULT 0,
  per_plate_rate_paisa BIGINT NOT NULL DEFAULT 0,
  extra_plates_paisa BIGINT NOT NULL DEFAULT 0,
  extra_charges_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  extra_charges_total_paisa BIGINT NOT NULL DEFAULT 0,
  approved_discount_paisa BIGINT NOT NULL DEFAULT 0,
  gross_settlement_paisa BIGINT NOT NULL DEFAULT 0,
  previously_invoiced_paisa BIGINT NOT NULL DEFAULT 0,
  delta_amount_paisa BIGINT NOT NULL DEFAULT 0,
  generated_document_type TEXT CHECK (generated_document_type IN ('INVOICE_DRAFT', 'DEBIT_NOTE', 'CREDIT_NOTE', 'NONE')),
  generated_document_id UUID,
  idempotency_key TEXT,
  notes TEXT,
  approved_by UUID REFERENCES users(id),
  finalized_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, reservation_id),
  FOREIGN KEY (tenant_id, reservation_id) REFERENCES venue_reservations(tenant_id, id)
);

-- =========================================================================
-- 12. Split Expense Allocations Across Events (Zero Double Counting)
-- =========================================================================
CREATE TABLE IF NOT EXISTS venue_expense_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  expense_id UUID NOT NULL,
  reservation_id UUID NOT NULL,
  allocated_paisa BIGINT NOT NULL CHECK (allocated_paisa > 0),
  cost_bucket TEXT NOT NULL CHECK (cost_bucket IN ('FOOD', 'DECORATION', 'STAFFING', 'OTHER')),
  notes TEXT,
  allocated_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, expense_id, reservation_id),
  FOREIGN KEY (tenant_id, reservation_id) REFERENCES venue_reservations(tenant_id, id)
);

-- =========================================================================
-- 13. In-App Notifications & Preferences
-- =========================================================================
CREATE TABLE IF NOT EXISTS in_app_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  user_id UUID REFERENCES users(id),
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  href TEXT,
  severity TEXT NOT NULL DEFAULT 'INFO' CHECK (severity IN ('INFO', 'WARNING', 'URGENT')),
  dedupe_key TEXT,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, dedupe_key)
);

CREATE TABLE IF NOT EXISTS notification_preferences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  user_id UUID NOT NULL REFERENCES users(id),
  expiring_holds BOOLEAN NOT NULL DEFAULT TRUE,
  follow_ups BOOLEAN NOT NULL DEFAULT TRUE,
  site_visits BOOLEAN NOT NULL DEFAULT TRUE,
  upcoming_events BOOLEAN NOT NULL DEFAULT TRUE,
  payment_milestones BOOLEAN NOT NULL DEFAULT TRUE,
  pending_approvals BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id)
);

-- =========================================================================
-- 14. Extend Existing Catalog Items & Quotations for Seamless Reuse
-- =========================================================================
ALTER TABLE catalog_items
  ADD COLUMN IF NOT EXISTS pricing_method TEXT NOT NULL DEFAULT 'FIXED'
    CHECK (pricing_method IN ('FIXED', 'PER_GUEST', 'PER_PLATE', 'PER_HOUR', 'PER_QUANTITY', 'CUSTOM')),
  ADD COLUMN IF NOT EXISTS is_venue_addon BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE quotations
  ADD COLUMN IF NOT EXISTS venue_metadata JSONB,
  ADD COLUMN IF NOT EXISTS reservation_id UUID,
  ADD COLUMN IF NOT EXISTS inquiry_id UUID;
