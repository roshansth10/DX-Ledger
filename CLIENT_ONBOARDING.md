# DX Ledger — New Client Onboarding Guide

This guide explains how DX Creative Studio onboards a new real business workspace cleanly (zero fictional data).

## 1. Prerequisites

- Authenticated **Platform Administrator** account with **TOTP MFA enabled**.
- Verified client details: registered legal name, trading name, PAN/VAT number (if registered), address, contact details, business category, fiscal year, and enabled modules.

## 2. Clean Workspace Creation

1. Sign in as Platform Admin and navigate to **Platform Admin → Onboard Client**.
2. Enter:
   - Registered business name & trading name
   - Unique workspace slug (used for public venue website route `/v/<slug>` if enabled)
   - Business category, currency (`NPR`), timezone (`Asia/Kathmandu`), default fiscal year (auto-derived from BS calendar)
   - Billing arrangement (one-time license, annual maintenance, or recurring subscription) and expiration date
   - Enabled modules:
     - **Core Billing** (always available)
     - **Venue & Banquet Management** (optional)
     - **Public Venue Website** (optional, requires Venue & Banquet)
   - Initial **Business Owner** full name & email address
3. Submit onboarding. DX Ledger creates:
   - Isolated tenant workspace & default branch
   - Essential defaults only (expense categories, units, permissions) — **zero fictional customers, invoices, or bookings**
   - A **single-use, SHA-256 hashed invitation link** (`/accept-invite?token=...`)

## 3. Owner Activation & Setup

1. Deliver the one-time invite link securely to the client owner (never share a default password!).
2. Owner opens the link, sets a strong password, and signs in.
3. Recommend immediately enabling **TOTP MFA** under **Settings → Security**.
4. Owner completes initial setup:
   - Business logo, address, phone, email, PAN/VAT details
   - Number format preference (South Asian `1,20,000.00` vs International)
   - Products & Services catalogue
   - Customers / Vendors
   - (If Venue-enabled) Halls, shifts, menus, packages, and Public Venue Website settings

## 4. Workspace Suspension & Offboarding

- Suspending a workspace blocks normal access while **preserving all historical financial records** for statutory retention and authorized export.
- Platform Admins cannot browse client financial records without an explicit, time-limited, audited `support_access_grants` record.
