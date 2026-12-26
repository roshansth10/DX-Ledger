# DX Ledger — Design System Specification

**Visual Direction:** Modern enterprise operational software — calm, compact, high-trust, and legible for daily cashiers, accountants, and venue managers.  
**Primary Reference:** [new-invoice.jpg](file:///c:/Users/TSB/OneDrive/Desktop/DX-%20Ledger/design-references/new-invoice.jpg)  
**Anti-Patterns Strictly Excluded:** Heavy gradients, glassmorphism, decorative KPI bloat, oversized hero cards, emojis in UI chrome, unnecessary animations, placeholder text, generic AI-generated dashboard layouts.

---

## 1. Color Palette Tokens

### Light Theme (Default)
| Token | Hex | Usage |
| --- | --- | --- |
| `--color-navy` | `#172B40` | Primary text, headings, strong data figures, logo wordmark |
| `--color-brand` | `#16734D` | Primary actions (`Review & issue`), active nav text/icon, key links (`+ Add item`), Balance Due emphasis |
| `--color-brand-hover` | `#125E3F` | Primary button hover state |
| `--color-brand-soft` | `#EAF5EF` | Active sidebar item pill, Balance Due row background, avatar chip (`DS`) |
| `--color-bg` | `#F6F7F8` | Application canvas background |
| `--color-surface` | `#FFFFFF` | Sidebar, top bar, cards, inputs, modals |
| `--color-surface-muted` | `#F1F3F5` | Table headers, neutral status pills (`Draft`), hover rows |
| `--color-border` | `#DFE4E8` | Hairline borders on cards, sidebar, inputs, table dividers |
| `--color-text-secondary` | `#64748B` | Labels, breadcrumbs, muted AD dates, helper descriptions |
| `--color-text-muted` | `#94A3B8` | Placeholders, disabled icons |

### Dark Theme (Accessible High-Contrast)
| Token | Hex | Usage |
| --- | --- | --- |
| `--color-bg` | `#0F1722` | App canvas |
| `--color-surface` | `#162231` | Cards, sidebar, top bar |
| `--color-surface-muted` | `#1E2D40` | Table headers, hover rows |
| `--color-border` | `#2B3B4F` | Borders & dividers |
| `--color-navy` | `#F1F5F9` | Primary text & headings |
| `--color-text-secondary` | `#94A3B8` | Secondary labels & metadata |
| `--color-brand` | `#27A56F` | Primary green action & links |
| `--color-brand-soft` | `#173A2C` | Active pills & highlighted totals |

### Semantic Status Tokens
| Status | Foreground | Background | Border | Context |
| --- | --- | --- | --- | --- |
| Confirmed / Paid / Synced | `#146342` | `#EAF5EF` | `#BFE3D0` | Confirmed booking, paid invoice, CBMS synced |
| Tentative Hold / Partial / Pending | `#9A5B06` | `#FEF6E7` | `#F6D9A5` | Expiring hold, partial payment, pending cheque |
| Overdue / Bounced / Cancelled / Error | `#B42318` | `#FEF1F0` | `#F6C8C4` | Overdue balance, bounced cheque, failed CBMS sync |
| Maintenance Block / Draft | `#475569` | `#F1F5F9` | `#CBD5E1` | Draft invoice, maintenance hall block |
| Demo Watermark / Info | `#1E40AF` | `#EFF6FF` | `#BFDBFE` | `DEMO` mode banner, informational alerts |

All text-on-background pairings must meet **WCAG AA** contrast (`>= 4.5:1` for body text, `>= 3:1` for large text and UI controls).

---

## 2. Typography & Numeric Formatting

- **Font Family:** `Inter` (primary UI) or `Geist` loaded via `next/font/google`; monospace fallback `JetBrains Mono` / `ui-monospace` only for booking codes (`BK-2083-024`), invoice numbers, and PAN IDs where helpful.
- **Type Scale:**
  - Page Title: `24px / 32px`, `600` weight, `-0.02em` tracking (`New invoice`)
  - Card / Section Title: `16px / 24px`, `600` weight (`Invoice summary`, `Linked payments`)
  - Body / Table Cells: `14px / 20px`, `400–500` weight
  - Secondary / Labels / Subtext: `12px / 16px`, `400–500` weight
  - Sidebar Group Headers: `11px / 16px`, `600` weight, uppercase, `0.05em` tracking (`SALES & BILLING`, `VENUE MANAGEMENT`, `ADMINISTRATION`)
- **Tabular Numerals:** `font-variant-numeric: tabular-nums` is mandatory on every monetary cell, invoice summary total, quantity, rate, KPI figure, and calendar count.
- **Alignment:** All numeric/monetary table headers and cells are **right-aligned**; text is left-aligned; compact status pills are left- or center-aligned consistently.
- **Dual BS/AD Dates:** Display BS date as primary (`11 Poush 2083`) and AD date directly beside or beneath in muted `#64748B` (`26 Dec 2026`).
- **Nepali Currency Display:** `NPR 565,000.00` (or `565,000.00` inside NPR-labeled columns). Use South Asian grouping (`1,20,000.00` or consistent standard grouping configurable in business settings — verify against tenant preference and reference invoice draft `510,000.00`).

---

## 3. Spacing, Radii & Elevation

- **Grid:** Strict `4px / 8px` spacing scale (`4, 8, 12, 16, 20, 24, 32`).
- **Corner Radii:** `6px` for inputs, buttons, badges, nav pills; `8px` for cards, modals, tables, dropdowns. Avoid `rounded-full` except for user avatars and compact status dots.
- **Borders:** `1px solid var(--color-border)` separates all primary surfaces.
- **Shadows:** Flat by default; subtle elevation only for floating popovers, modals, and dropdowns (`0 4px 16px rgba(23, 43, 64, 0.08)`).
- **Transitions:** Fast and restrained (`120ms–180ms ease-out`). No bounce/spring animations.

---

## 4. Application Shell & Navigation Layout

```text
+-------------------------------------------------------------------+
| [DX] Ledger       | Sales / Invoices / New invoice | FY 2083/84 |DS|
| [Everest Banquets]|-----------------------------------------------|
|                   |  New invoice [Draft]   [Save draft][Review &  |
| Overview          |                                     issue]    |
|                   |  +-----------------------+  +---------------+ |
| WORKSPACE         |  | Customer | Date (BS/AD)|  | Invoice       | |
|  Invoices      *  |  | Booking  | Type        |  | Summary       | |
|  Quotations       |  +-----------------------+  | (sticky)      | |
|  Customers        |  | Line Items Table      |  | Balance due   | |
|  Payments         |  | + Add item            |  +---------------+ |
|  Purchases/Exp    |  +-----------------------+  +---------------+ |
|  Vendors          |  | Terms    | Notes      |  | Linked        | |
|  Reports          |  +-----------------------+  | payments      | |
|                   |                             +---------------+ |
| VENUE MANAGEMENT  |                                               |
|  Calendar         |                                               |
|  Bookings         |                                               |
|  Inquiries (CRM)  |                                               |
|  Halls & Branches |                                               |
|  Packages & Menus |                                               |
|  Event Orders     |                                               |
|  Profitability    |                                               |
|                   |                                               |
| ADMINISTRATION    |                                               |
|  Users & Roles    |                                               |
|  Audit Logs       |                                               |
|  Backup & Recovery|                                               |
|  Business Settings|                                               |
+-------------------------------------------------------------------+
```

- **Sidebar:** `232px` expanded, collapsible to `64px` icon rail on desktop; slide-over drawer on tablet/mobile. Groups are collapsible. `VENUE MANAGEMENT` renders **only** when `venue_banquet` is enabled for the active tenant.
- **Top Bar:** `56px` height, breadcrumbs on left, FY selector (`FY 2083/84`), notifications button, theme toggle, and user profile menu on right. When `compliance_mode = 'DEMO'`, display a subtle non-intrusive `DEMO MODE` indicator pill in the top bar.
- **Responsive Breakpoints:**
  - Desktop (`>= 1280px`): Full sidebar + 2-column invoice editor (`~65% / 35%` sticky summary).
  - Tablet (`768px–1279px`): Collapsed sidebar rail or drawer; compact scrollable tables.
  - Mobile (`< 768px`): Owner monitoring layout — bottom nav or compact drawer, stacked KPI summary cards, swipeable/card-adapted lists.

---

## 5. Core Component Specifications

### 5.1 Invoice Editor (Matched to `design-references/new-invoice.jpg`)
- **Left Column (`flex-1`):**
  1. Metadata Card: Customer search-select (`*`), dual BS/AD Invoice Date picker (`*`), optional linked Booking chip (`BK-2083-024`, shown only if `venue_banquet` enabled), Invoice Type (`TAX_INVOICE`, `PAN_BILL`, `ABBREVIATED`).
  2. Line Items Card: Drag handle (`⋮⋮`), item title + muted subtitle description, numeric `Qty`, `Rate (NPR)`, calculated right-aligned `Amount (NPR)`, delete trash icon, `+ Add item` green action link. Tax-class pill visible per row for mixed-tax invoices.
  3. Terms & Notes Card: Payment terms select (`Due within 15 days`, `Due on receipt`, custom) + optional notes textarea.
- **Right Column (`360px` sticky on desktop):**
  1. `Invoice summary` card: Subtotal, editable Discount input with `-X.XX` display, Taxable amount, Exempt amount (when > 0), VAT (13%), bold `Total`, Advance received (`-X.XX`), soft-green highlighted **`Balance due`** row (`#EAF5EF` bg, `#16734D` bold text), Nepali amount-in-words caption.
  2. `Linked payments` card: `+ Add payment` green link, compact table (dual BS/AD date, Method, Reference, right-aligned Amount), bold `Total received` footer.

### 5.2 Keyboard Shortcuts (Cashiers & Billing Staff)
| Shortcut | Action |
| --- | --- |
| `/` or `Ctrl+K` | Global command/customer search |
| `Alt+N` | Append new invoice line item row and focus description |
| `Ctrl+S` | Save draft |
| `Ctrl+Enter` | Open `Review & issue` confirmation dialog |
| `Escape` | Close active modal/dropdown |
| `Tab` / `Enter` | Advance through row cells (`Item → Qty → Rate → next row`) |

### 5.3 Booking Calendar (Phase 3)
- Header controls: BS / AD mode toggle, Day / Week / Month view switcher, Hall filter chips, Today button, `+ New booking` button.
- Shift bars clearly labeled by status color (Confirmed, Tentative Hold with expiry badge, Maintenance Block, Completed).
- Optional subtle auspicious *lagan* marker dot/label in day cell headers.
- Clicking an empty slot opens pre-filled booking modal; clicking an existing block opens right-side details drawer.

### 5.4 Essential States
Every view must implement clean, restrained states for:
- **Loading:** Neutral shimmer skeletons matching table/card dimensions.
- **Empty:** Concise explanation + single primary CTA (no oversized illustrations).
- **Validation Error:** Inline field-level error messages in `#B42318` directly beneath offending input.
- **Immutability Warning:** Explicit confirmation modal before `Review & issue` stating: *"Once issued, this invoice cannot be edited or deleted. Corrections require a credit or debit note."*
- **Offline State:** Persistent top amber banner blocking official issuance & final payments while allowing local draft recovery.

---

## 6. Print & PDF Layouts

1. **A4 Standard Invoice / Tax Invoice / Credit Note:**
   - Company logo, legal name, address, phone, PAN/VAT number.
   - Document heading (`TAX INVOICE` / `INVOICE` / `CREDIT NOTE` — clearly marked **`DEMO — NOT VALID FOR TAX`** when `compliance_mode = 'DEMO'`).
   - Copy label (`ORIGINAL`, `COPY OF ORIGINAL (1)`, etc.) driven by `document_print_logs`.
   - Buyer name, PAN/VAT, address, invoice number, BS/AD dates, FY.
   - Crisp bordered item table, totals breakdown, amount in Nepali words, linked advance / net due, authorized signature block, print audit footer.
2. **80mm Thermal Receipt:**
   - Narrow single-column layout (`max-width: 72mm` printable area), high-contrast black-on-white typography, wrapped item lines, totals, receipt/copy label, `DEMO` banner if unverified.
3. **Banquet Event Order (BEO):**
   - Strictly operational layout (event timings, hall, guaranteed + buffer guests, menu sections, decor/setup checklist, manager contact). **Zero prices, costs, or margins printed.**
