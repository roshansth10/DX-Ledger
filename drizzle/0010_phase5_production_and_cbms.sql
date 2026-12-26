-- DX Ledger — Migration 0010: Phase 5 Production Readiness, Auth Tokens, Regulatory Gate & CBMS

-- =========================================================================
-- 1. Extend Tenants for Commercial Onboarding & Regulatory Activation Gate
-- =========================================================================
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS business_category TEXT NOT NULL DEFAULT 'GENERAL',
  ADD COLUMN IF NOT EXISTS currency CHAR(3) NOT NULL DEFAULT 'NPR',
  ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'Asia/Kathmandu',
  ADD COLUMN IF NOT EXISTS billing_arrangement TEXT NOT NULL DEFAULT 'SUBSCRIPTION'
    CHECK (billing_arrangement IN ('ONE_TIME_LICENSE', 'ANNUAL_MAINTENANCE', 'SUBSCRIPTION')),
  ADD COLUMN IF NOT EXISTS subscription_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS regulatory_state TEXT NOT NULL DEFAULT 'DOCUMENT_PREP'
    CHECK (
      regulatory_state IN (
        'DOCUMENT_PREP',
        'PENDING_VERIFICATION',
        'APPROVED_PAN',
        'APPROVED_VAT',
        'CBMS_ENABLED'
      )
    );

-- =========================================================================
-- 2. Extend Users for Mandatory MFA Policy (Platform Admins Required)
-- =========================================================================
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS mfa_required BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE users SET mfa_required = TRUE WHERE is_platform_admin = TRUE;

-- =========================================================================
-- 3. Single-Use Invitation & Password Reset Tokens (SHA-256 Hashed Only)
-- =========================================================================
CREATE TABLE IF NOT EXISTS auth_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id UUID REFERENCES tenants(id),
  token_type TEXT NOT NULL CHECK (token_type IN ('INVITATION', 'PASSWORD_RESET')),
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_tokens_user_type
  ON auth_tokens(user_id, token_type, expires_at DESC);

-- =========================================================================
-- 4. Audited Regulatory Activation Records
-- =========================================================================
CREATE TABLE IF NOT EXISTS regulatory_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  target_state TEXT NOT NULL CHECK (
    target_state IN (
      'DOCUMENT_PREP',
      'PENDING_VERIFICATION',
      'APPROVED_PAN',
      'APPROVED_VAT',
      'CBMS_ENABLED'
    )
  ),
  evidence_reference TEXT NOT NULL,
  pan_vat_verified TEXT,
  approved_by_user_id UUID NOT NULL REFERENCES users(id),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reg_approvals_tenant
  ON regulatory_approvals(tenant_id, created_at DESC);

-- =========================================================================
-- 5. IRD CBMS Configurations (AES-256-GCM Encrypted Credentials)
-- =========================================================================
CREATE TABLE IF NOT EXISTS cbms_configurations (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id),
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  endpoint_url TEXT,
  seller_pan TEXT,
  username_encrypted BYTEA,
  password_encrypted BYTEA,
  realtime_required BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =========================================================================
-- 6. IRD CBMS Transactional Outbox (Redacted Logs & Deduplication)
-- =========================================================================
CREATE TABLE IF NOT EXISTS cbms_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  document_type TEXT NOT NULL CHECK (document_type IN ('INVOICE', 'CREDIT_NOTE')),
  document_id UUID NOT NULL,
  dedupe_key CHAR(64) NOT NULL,
  payload_json JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'DISABLED_DEMO'
    CHECK (status IN ('DISABLED_DEMO', 'PENDING', 'RETRYING', 'UNCERTAIN', 'SYNCED', 'FAILED')),
  attempt_count INT NOT NULL DEFAULT 0,
  next_retry_at TIMESTAMPTZ,
  last_http_status INT,
  last_ird_code TEXT,
  last_response_redacted TEXT,
  last_error TEXT,
  synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, dedupe_key)
);

CREATE INDEX IF NOT EXISTS idx_cbms_outbox_status
  ON cbms_outbox(tenant_id, status, next_retry_at);

-- =========================================================================
-- 7. Scheduled Background Job Idempotency & Execution Log
-- =========================================================================
CREATE TABLE IF NOT EXISTS scheduled_job_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_name TEXT NOT NULL,
  execution_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('RUNNING', 'COMPLETED', 'FAILED')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT
);

CREATE INDEX IF NOT EXISTS idx_scheduled_job_runs_name
  ON scheduled_job_runs(job_name, started_at DESC);
