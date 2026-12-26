# DX Ledger — Public Venue Asset & Licensing Manifest

All visual assets stored under `public/demo-venues/everest-banquets/` are **original AI-generated demonstration photography** created exclusively for the fictional showcase venue **Everest Banquets**. They do **not** depict a real commercial venue, real customers, or copyrighted third-party photographs.

---

## 1. Active Demonstration Assets (`public/demo-venues/everest-banquets/`)

| Filename | Format | Aspect / Usage | Description | Provenance & License |
| --- | --- | --- | --- | --- |
| `hero-ballroom.jpg` | JPEG | 16:9 · Homepage Hero, Temporary Machhapuchhre Terrace showcase, Gallery (`WEDDINGS`) | Heritage Kathmandu banquet hall with carved timber beams, ivory silk drapery, brass chandeliers, marigold-jasmine floral stage, and forest-green accents | Original AI-generated demonstration image created in-project. Zero third-party copyright encumbrances. Fictional venue only. |
| `hall-sagarmatha.jpg` | JPEG | 16:9 · Sagarmatha Grand Ballroom, Gallery (`RECEPTIONS`) | Soaring pillar-free reception hall with warm ivory paneled walls, deep forest-green velvet drapery, crystal-brass chandeliers, and symmetrical round tables | Original AI-generated demonstration image created in-project. Zero third-party copyright encumbrances. Fictional venue only. |
| `hall-annapurna.jpg` | JPEG | 4:3 · Intro/About editorial spread, Annapurna Crystal Hall, Gallery (`HALL_INTERIORS`) | Intimate luxury banquet hall with cream plaster walls, dark timber & forest-green paneling, pendant chandeliers, and arched twilight windows overlooking valley hills | Original AI-generated demonstration image created in-project. Zero third-party copyright encumbrances. Fictional venue only. |

---

## 2. Pending Additional Photography Slots

Due to image-generation capacity reset timing during Phase 4, the remaining 4 gallery categories (**Garden Events**, **Decoration**, **Food & Culinary**, **Corporate Events**) and a dedicated outdoor garden photograph for **Machhapuchhre Garden Terrace** are left ready to populate via **DX Ledger → Venue Management → Website Management → Gallery & Media** (`/venue/website`) using either:
- Real client-authorized venue photography (recommended before any live launch), or
- Additional bespoke demonstration assets once generated.

---

## 3. Client Production Asset & Consent Policy

When deploying DX Ledger's public website for a real party palace or hospitality business:
1. Obtain written ownership or commercial license rights for every uploaded photograph.
2. Obtain consent from couples/clients and recognizable guests before publishing real event photography in the public gallery.
3. Upload images only through **Website Management → Gallery & Media**, which validates magic bytes (`JPEG`, `PNG`, `WEBP` only), caps file size at `5 MB`, strips JPEG EXIF/GPS metadata, and rejects SVG/HTML/script files.
4. For multi-node production hosting, replace the local development adapter (`src/lib/media-storage.ts`) with encrypted object storage (S3 / Cloudflare R2 / GCS) during Phase 5.
