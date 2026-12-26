# DX Ledger — Phase 4 Plan: Public Venue Website & Booking Integration

**Scope:** Multi-tenant, reusable luxury hospitality public website under `/v/[tenantSlug]`, integrated directly with DX Ledger's existing Venue & Banquet CRM, availability engine, and integer-paisa billing calculation engine. Compliance mode stays strictly `DEMO`.

---

## 1. Security Audit of Existing `src/modules/venue/public-projections.ts`

Before exposing any anonymous endpoints, the existing Phase 3 draft helper was audited and identified these required hardening fixes:

| Gap Found | Risk | Phase 4 Fix |
| --- | --- | --- |
| No tenant slug resolution or publication check | Unpublished or venue-disabled tenants could be queried if UUID guessed | `resolvePublishedVenueBySlug()` checks `tenants.status = 'ACTIVE'`, `venue_banquet` + `public_venue_site` enabled, and `venue_websites.status = 'PUBLISHED'` (unless Owner/Manager preview). |
| Missing `archived_at IS NULL` & `is_public = TRUE` checks | Archived or private halls/packages could appear publicly | Enforce `archived_at IS NULL`, `is_active = TRUE`, `is_public = TRUE` on halls, packages, package versions, and `is_public_addon = TRUE` on add-ons. |
| Checked only `venue_reservations` (not `venue_hall_allocations`) | Multi-hall bookings could falsely appear available on secondary halls | Query both `venue_hall_allocations` (active) and `venue_reservations` using exact `buildEventIntervals()` + `resolveShiftTimesTx()` shift ranges. |
| No future date range cap | Anonymous enumeration of arbitrary historical/future bookings | Enforce `dateAd` strictly within `[todayAd, todayAd + maxAvailabilityDaysAhead]` (default `365` days). |
| Exposed `HOLD` vs `UNAVAILABLE` distinction & raw `shiftType` | Minor operational leakage of tentative vs confirmed pipeline | Return only `{ status: 'AVAILABLE' \| 'UNAVAILABLE' }` per requested hall and shift. |
| Missing internal cost stripping guard | Risk if query projection changed | Explicit allowlisted public DTOs; `estimatedCostPaisa` never selected or serialized. |
| No staff notification on website inquiry | New website leads could go unnoticed in CRM | Insert `in_app_notifications` (`category = 'WEBSITE_INQUIRY'`, `severity = 'URGENT'`, `href = '/venue/inquiries'`). |
| No persistent rate limiting, honeypot, or idempotency | Spam, floods, and duplicate CRM leads | PostgreSQL-backed `public_rate_limits`, hidden honeypot field, and partial unique index on `(tenant_id, idempotency_key)`. |

---

## 2. Multi-Tenant Publication & Isolation Model

- **Dual module gate:** Public site resolves only when **both** `tenant_modules.venue_banquet = TRUE` and `tenant_modules.public_venue_site = TRUE`.
- **Draft vs Published split:** `venue_websites` stores separate `draft_config` and `published_config` JSONB documents so Owner/Manager edits never leak until explicitly published.
- **Database context:** Anonymous public requests execute through `withPublicTenantTx(tenantId, fn)` running as restricted runtime role `dx_app_user` (`NOBYPASSRLS`) with transaction-local `app.current_tenant_id` (`is_local = true`).
- **SEO safety:** `noindex = TRUE` by default; `robots.ts` disallows `/api`, `/platform-admin`, `/settings`, `/invoices`, `/venue`, `/login`. Fictional demo venues are never indexed.
- **Custom domain readiness:** `venue_websites.custom_domain` (nullable unique) prepares future host-header domain mapping without purchasing or configuring real domains.

---

## 3. Public API Contracts (`/api/public/v/[tenantSlug]/`)

- `GET /site` — Published brand, theme, hero, intro, about, contact, SEO, legal copy.
- `GET /halls` — Public non-archived halls (capacity, facilities, highlights, optional public base rent).
- `GET /packages` — Published packages & latest published version (veg/non-veg menu, min guests, conditions; zero supplier costs).
- `GET /gallery` — Published categorized gallery items (`WEDDINGS`, `RECEPTIONS`, `HALL_INTERIORS`, `GARDEN_EVENTS`, `DECORATION`, `FOOD`, `CORPORATE`).
- `POST /availability` — Rate-limited live availability check returning allowlisted `AVAILABLE`/`UNAVAILABLE` + suitable alternatives.
- `POST /estimate` — Rate-limited server-authoritative `BigInt` paisa calculation (enforces `minGuests`, rejects unpublished/cross-tenant IDs, ignores client prices, discloses 13% VAT clearly).
- `POST /inquiries` — Rate-limited 4-step inquiry submission (honeypot + Zod + tag stripping + phone normalization + idempotency key + CRM lead + urgent staff notification). Never creates reservations, invoices, or payments.
- `GET /media/[assetId]` — Serves public uploaded tenant image bytes with validated MIME type and `X-Content-Type-Options: nosniff`.

Admin Website Management APIs (`/api/venue/website/*`, gated by `venue_banquet` + `venue:website_manage` for `OWNER`/`MANAGER` only):
- `GET/PATCH /api/venue/website`
- `POST /api/venue/website/publish`
- `GET/POST/PATCH/DELETE /api/venue/website/gallery`
- `POST /api/venue/website/media`

---

## 4. Public Hospitality Design System

- **Palette:** Ivory `#F8F5EF`, Deep Forest `#1D3029`, Muted Gold `#AA8B55`, Charcoal `#292724`, Warm Sand `#E9DFD0`.
- **Typography:** `Cormorant Garamond` (editorial serif headings) + `Manrope` (body & UI controls) loaded via `next/font/google`.
- **Motion:** `gsap` + `ScrollTrigger` + `lenis` (desktop `>= 1024px` only, disabled automatically under `prefers-reduced-motion: reduce`).
- **Strictly isolated** from the DX Ledger administrative theme/sidebar/auth chrome.

---

## 5. Media Storage & Security

- Local development adapter (`src/lib/media-storage.ts`) storing files at `storage/venue-media/<tenantId>/<uuid>.<ext>` (documented as local dev only, ready for S3/R2 swap in Phase 5).
- Magic-byte verification (`JPEG`, `PNG`, `WEBP` only — rejects SVG, HTML, scripts, PDFs, spoofed MIME types).
- Max file size `5 MB`, UUID filenames (zero path traversal), JPEG EXIF/APP1 metadata stripping.
- Bespoke demonstration photography generated for Everest Banquets and tracked in `ASSET_MANIFEST.md`.

---

## 6. Database Migration Plan (Additive Only)

- `drizzle/0008_phase4_public_website.sql`: `venue_websites`, `venue_gallery_items`, `venue_media_assets`, `public_rate_limits`, plus additive columns on `venue_halls`, `venue_packages`, `venue_package_versions`, `catalog_items`, `venue_inquiries`.
- `drizzle/0009_phase4_rls_and_grants.sql`: Fail-closed RLS (`ENABLE ROW LEVEL SECURITY` + `NO FORCE`) on tenant tables and least-privilege grants to `dx_app_user`.

---

## 7. Milestones & Acceptance Criteria

- **4A — Foundation:** Backup, packages, migrations `0008`–`0009`, `withPublicTenantTx`, rate limiter, media adapter, idempotent `seed-phase4.ts`, public layout, header/footer, Homepage.
- **4B — Content & Admin:** About, Halls & Hall Detail, Packages, Gallery + Keyboard Lightbox, Contact/Privacy/Terms, DX Ledger Website Management module.
- **4C — Functional Integration:** Public APIs, Live Availability Checker, Cost Estimator, 4-Step Inquiry Form, CRM + Staff Notification integration, `robots.ts` & `sitemap.ts`.
- **4D — Visual Polish:** GSAP/ScrollTrigger/Lenis `MotionProvider`, reduced-motion safeguards, responsive desktop/tablet/mobile refinement.
- **4E — Final QA:** `phase4-public-website.test.ts` (all 28 acceptance scenarios covered), full build & test gates, live Playwright E2E journey & screenshots, Lighthouse audit, updated docs & `phase4_walkthrough.md`.
