-- DX Ledger — Migration 0008: Phase 4 Public Venue Website & Booking Integration (Additive)

-- =========================================================================
-- 1. Multi-Tenant Public Website Configuration (Draft / Published Split)
-- =========================================================================
CREATE TABLE IF NOT EXISTS venue_websites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL UNIQUE REFERENCES tenants(id),
  custom_domain TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED')),
  published_at TIMESTAMPTZ,
  published_by UUID REFERENCES users(id),
  noindex BOOLEAN NOT NULL DEFAULT TRUE,
  draft_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  published_config JSONB,
  updated_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =========================================================================
-- 2. Categorized Public Gallery
-- =========================================================================
CREATE TABLE IF NOT EXISTS venue_gallery_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  category TEXT NOT NULL CHECK (
    category IN (
      'WEDDINGS',
      'RECEPTIONS',
      'HALL_INTERIORS',
      'GARDEN_EVENTS',
      'DECORATION',
      'FOOD',
      'CORPORATE'
    )
  ),
  title TEXT NOT NULL,
  caption TEXT,
  alt_text TEXT NOT NULL,
  image_url TEXT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_venue_gallery_tenant_cat
  ON venue_gallery_items(tenant_id, category, sort_order);

-- =========================================================================
-- 3. Uploaded Media Assets (Tenant-Scoped Metadata)
-- =========================================================================
CREATE TABLE IF NOT EXISTS venue_media_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  storage_key TEXT NOT NULL UNIQUE,
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  byte_size INT NOT NULL CHECK (byte_size > 0 AND byte_size <= 5242880),
  sha256_hex CHAR(64) NOT NULL,
  is_public BOOLEAN NOT NULL DEFAULT TRUE,
  uploaded_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

-- =========================================================================
-- 4. Persistent Windowed Rate Limiting (Public APIs)
-- =========================================================================
CREATE TABLE IF NOT EXISTS public_rate_limits (
  scope TEXT NOT NULL,
  key_hash CHAR(64) NOT NULL,
  window_start TIMESTAMPTZ NOT NULL,
  hit_count INT NOT NULL DEFAULT 1,
  PRIMARY KEY (scope, key_hash, window_start)
);

-- =========================================================================
-- 5. Additive Visibility & Public Metadata Columns
-- =========================================================================
ALTER TABLE venue_halls
  ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS public_slug TEXT,
  ADD COLUMN IF NOT EXISTS public_summary TEXT,
  ADD COLUMN IF NOT EXISTS public_highlights JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS show_base_rent_public BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_venue_halls_public_slug
  ON venue_halls(tenant_id, public_slug)
  WHERE public_slug IS NOT NULL;

ALTER TABLE venue_packages
  ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS public_sort_order INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS public_conditions TEXT;

ALTER TABLE venue_package_versions
  ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE catalog_items
  ADD COLUMN IF NOT EXISTS is_public_addon BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS public_description TEXT;

ALTER TABLE venue_inquiries
  ADD COLUMN IF NOT EXISTS public_reference TEXT,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS selected_package_id UUID,
  ADD COLUMN IF NOT EXISTS selected_package_version_id UUID,
  ADD COLUMN IF NOT EXISTS selected_addons_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS estimate_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS preferred_contact_method TEXT,
  ADD COLUMN IF NOT EXISTS privacy_accepted_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_venue_inquiries_idem
  ON venue_inquiries(tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_venue_inquiries_pub_ref
  ON venue_inquiries(tenant_id, public_reference)
  WHERE public_reference IS NOT NULL;
