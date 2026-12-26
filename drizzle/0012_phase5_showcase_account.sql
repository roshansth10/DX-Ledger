-- DX Ledger — Migration 0012: Restricted Client Showcase Account & Tenant Flag

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS is_showcase_user BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS is_showcase_tenant BOOLEAN NOT NULL DEFAULT FALSE;

-- Enforce at database layer that a showcase account can NEVER be a platform administrator
ALTER TABLE users DROP CONSTRAINT IF EXISTS chk_showcase_not_platform_admin;
ALTER TABLE users
  ADD CONSTRAINT chk_showcase_not_platform_admin
  CHECK (NOT (is_showcase_user AND is_platform_admin));

CREATE INDEX IF NOT EXISTS idx_users_showcase ON users(is_showcase_user) WHERE is_showcase_user = TRUE;
CREATE INDEX IF NOT EXISTS idx_tenants_showcase ON tenants(is_showcase_tenant) WHERE is_showcase_tenant = TRUE;
