import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';
import { websiteConfigSchema } from '../modules/venue/website-config';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

async function seedPhase4() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') {
    throw new Error('Demo seed scripts are disabled in production.');
  }
  const migrationUrl = process.env.MIGRATION_DATABASE_URL;
  if (!migrationUrl) throw new Error('MIGRATION_DATABASE_URL is not set.');

  const client = new Client({ connectionString: migrationUrl });
  await client.connect();

  const EB = '10000000-0000-4000-8000-000000000001';
  const HA = '10000000-0000-4000-8000-000000000002';
  const BR_MAIN = '20000000-0000-4000-8000-000000000001';
  const OWNER = '00000000-0000-4000-8000-000000000011';
  const HALL_SGB = '40000000-0000-4000-8000-000000000001';
  const HALL_ACH = '40000000-0000-4000-8000-000000000002';
  const HALL_MCT = '40000000-0000-4000-8000-000000000003';

  const IMG = (file: string) => `/demo-venues/everest-banquets/${file}`;

  const everestConfig = websiteConfigSchema.parse({
    brandName: 'Everest Banquets',
    tagline: 'Timeless Nepali hospitality for weddings, receptions, and landmark gatherings.',
    isDemoShowcase: true,
    demoNotice:
      'Demonstration showcase venue — fictional business data and illustrative pricing powered by DX Ledger.',
    theme: {
      ivory: '#F8F5EF',
      forest: '#1D3029',
      gold: '#AA8B55',
      charcoal: '#292724',
      sand: '#E9DFD0',
    },
    hero: {
      eyebrow: 'Kathmandu Valley · Fictional Demo Venue',
      headline: 'Where Nepali hospitality meets quiet grandeur',
      subheadline:
        'Three thoughtfully composed banquet spaces designed for weddings, receptions, family ceremonies, and executive gatherings.',
      imageUrl: IMG('hero-ballroom.jpg'),
      imageAlt: 'Everest Banquets grand ballroom dressed for an evening wedding reception',
      primaryCtaLabel: 'Explore Our Venue',
      secondaryCtaLabel: 'Check Availability',
    },
    intro: {
      eyebrow: 'The Venue',
      title: 'Spaces shaped around warmth, ceremony, and unhurried celebration',
      body: 'From the first family site visit to the final evening toast, our team coordinates hall layouts, seasonal menus, floral staging, and floor service under one roof. Every space adapts gracefully from intimate engagement dinners to 600-guest wedding receptions.',
      imageUrl: IMG('hall-annapurna.jpg'),
      imageAlt: 'Warm twilight view inside Annapurna Crystal Hall overlooking Kathmandu hills',
    },
    about: {
      title: 'Designed for calm, seamless hosting',
      lead: 'Everest Banquets is a fictional demonstration venue showcasing DX Ledger’s integrated hospitality website and management platform.',
      story:
        'Our approach brings together architectural calm, generous dining service, and practical event planning. Rather than rushing ceremonies through crowded rooms, every booking includes dedicated setup and cleanup windows, attentive floor coordination, and clear written quotations before any commitment.',
      philosophyTitle: 'Hospitality Philosophy',
      philosophyBody:
        'Thoughtful events feel effortless to guests because the preparation behind them is disciplined. We pair warm Nepali dining traditions with transparent per-plate pricing, reliable backup power, and dedicated operational sheets for kitchen, decor, and floor teams.',
      approachPoints: [
        {
          title: 'Private Consultations',
          description: 'Walk through hall configurations, lighting options, and preferred dates before placing a hold.',
        },
        {
          title: 'Transparent Estimates',
          description: 'Explore indicative per-plate packages and add-ons online with clear tax disclosure.',
        },
        {
          title: 'Dedicated Setup Buffers',
          description: 'Every reservation reserves dedicated setup and cleanup windows to keep schedules unhurried.',
        },
        {
          title: 'In-House Culinary Care',
          description: 'Balanced vegetarian, non-vegetarian, and regional Nepali courses prepared fresh for service.',
        },
      ],
      imageUrl: IMG('hall-annapurna.jpg'),
      imageAlt: 'Arched twilight windows and brass chandeliers at Everest Banquets',
    },
    celebrations: [
      {
        title: 'Weddings',
        description: 'Traditional mandap staging, family dining comfort, and full-day ceremonial flexibility.',
        imageUrl: IMG('hero-ballroom.jpg'),
      },
      {
        title: 'Receptions',
        description: 'Candlelit grand ballroom seating with generous stage proportions and warm acoustics.',
        imageUrl: IMG('hall-sagarmatha.jpg'),
      },
      {
        title: 'Engagements & Bratabandha',
        description: 'Intimate halls suited for blessings, family luncheons, and close-knit rituals.',
        imageUrl: IMG('hall-annapurna.jpg'),
      },
      {
        title: 'Garden Celebrations',
        description: 'Open-air twilight gatherings for seasonal outdoor receptions and family milestones.',
      },
      {
        title: 'Corporate Galas',
        description: 'Executive conferences, annual meetings, and formal award dinners with reliable AV support.',
      },
    ],
    contact: {
      phone: '+977-01-4000000 (Demo)',
      whatsapp: '9779800000000',
      email: 'events@everestbanquets.demo',
      address: 'Kathmandu Valley, Nepal (Demo Location)',
      openingHours: 'Sunday – Saturday, 09:00 – 20:00 NPT',
      mapEmbedUrl: null,
      instagramUrl: '',
      facebookUrl: '',
    },
    inquirySettings: {
      maxAvailabilityDaysAhead: 365,
      estimateVatRateBps: 1300,
      showEstimatedVat: true,
      taxDisclosureNote:
        'Indicative prices shown exclude 13% VAT unless noted otherwise. Official quotations are prepared by the venue team after confirming your date and menu.',
    },
    legal: {
      privacyTitle: 'Privacy Policy (Demo Venue)',
      privacyBody:
        'Information submitted via the Everest Banquets demonstration website (name, phone number, email, event preferences, and notes) is stored exclusively inside the tenant’s isolated DX Ledger workspace to review availability and prepare a requested quotation. We do not sell, share, or expose guest records on public pages.',
      termsTitle: 'Terms & Conditions (Demo Venue)',
      termsBody:
        'Live availability checks, cost estimates, and inquiry submissions are non-binding demonstrations only. They do not guarantee a hall reservation, issue an official tax invoice, or create a payment obligation. All bookings require formal review and confirmation by authorized venue staff.',
    },
    seo: {
      title: 'Everest Banquets — Demo Weddings & Banquet Venue',
      description:
        'Fictional demonstration hospitality website integrated with DX Ledger: explore halls, menus, live availability, and event cost estimates.',
      ogImageUrl: IMG('hero-ballroom.jpg'),
    },
  });

  try {
    await client.query('BEGIN');

    // 1. Enable public_venue_site ONLY for Everest Banquets (Himalaya stays disabled)
    await client.query("SELECT set_config('app.is_platform_admin', 'true', true)");
    await client.query(
      `INSERT INTO tenant_modules (tenant_id, module_key, is_enabled, enabled_at)
       VALUES
         ($1, 'public_venue_site', TRUE, now()),
         ($2, 'public_venue_site', FALSE, NULL)
       ON CONFLICT (tenant_id, module_key)
       DO UPDATE SET is_enabled = EXCLUDED.is_enabled`,
      [EB, HA],
    );

    // 2. Scope to Everest Banquets
    await client.query("SELECT set_config('app.is_platform_admin', 'false', true)");
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [EB]);

    // 3. Upsert published website config (noindex=true for demo venue!)
    await client.query(
      `INSERT INTO venue_websites (tenant_id, status, published_at, published_by, noindex, draft_config, published_config, updated_by)
       VALUES ($1, 'PUBLISHED', now(), $2, TRUE, $3::jsonb, $3::jsonb, $2)
       ON CONFLICT (tenant_id) DO UPDATE
       SET draft_config = EXCLUDED.draft_config,
           published_config = EXCLUDED.published_config,
           updated_at = now()`,
      [EB, OWNER, JSON.stringify(everestConfig)],
    );

    // 4. Enrich the 3 existing Everest halls with public slugs, summaries, highlights, and verified images
    const hallUpdates = [
      {
        id: HALL_SGB,
        slug: 'sagarmatha-grand-ballroom',
        summary: 'Our flagship pillar-free ballroom for grand wedding receptions, gala dinners, and multi-family celebrations.',
        highlights: ['Pillar-free reception layout', 'Dedicated bridal & family suite', 'Acoustic wall paneling', 'Full backup generator'],
        photos: [IMG('hall-sagarmatha.jpg')],
        showRent: false,
      },
      {
        id: HALL_ACH,
        slug: 'annapurna-crystal-hall',
        summary: 'An intimate, warmly lit hall ideal for engagements, Bratabandha luncheons, and executive gatherings.',
        highlights: ['Natural dusk light windows', 'Climate-controlled comfort', 'Private pre-function foyer', 'Configurable seating plans'],
        photos: [IMG('hall-annapurna.jpg')],
        showRent: false,
      },
      {
        id: HALL_MCT,
        slug: 'machhapuchhre-garden-terrace',
        summary: 'Open-air landscaped lawn suited for twilight weddings, cocktails, and outdoor receptions (representative venue imagery shown).',
        highlights: ['Canopy string lighting', 'Floral mandap pavilion space', 'Adjacent covered dining area', 'Easy guest drop-off'],
        photos: [IMG('hero-ballroom.jpg')],
        showRent: false,
      },
    ];
    for (const h of hallUpdates) {
      await client.query(
        `UPDATE venue_halls
         SET is_public = TRUE,
             public_slug = COALESCE(public_slug, $2),
             public_summary = COALESCE(public_summary, $3),
             public_highlights = CASE WHEN public_highlights = '[]'::jsonb THEN $4::jsonb ELSE public_highlights END,
             photo_urls = $5::jsonb,
             show_base_rent_public = $6
         WHERE id = $1 AND tenant_id = $7`,
        [h.id, h.slug, h.summary, JSON.stringify(h.highlights), JSON.stringify(h.photos), h.showRent, EB],
      );
    }

    // 5. Mark existing Silver / Gold / Platinum packages public with sort order & conditions
    await client.query(
      `UPDATE venue_packages SET is_public = TRUE, public_sort_order = CASE tier WHEN 'SILVER' THEN 1 WHEN 'GOLD' THEN 2 WHEN 'PLATINUM' THEN 3 ELSE 4 END,
       public_conditions = COALESCE(public_conditions, 'Minimum guest guarantee applies. Menu substitutions may be requested during consultation.')
       WHERE tenant_id = $1`,
      [EB],
    );

    // 6. Mark venue add-ons in catalog_items as public add-ons
    await client.query(
      `UPDATE catalog_items
       SET is_public_addon = TRUE,
           public_description = COALESCE(public_description, description, 'Available as an optional enhancement to any banquet package.')
       WHERE tenant_id = $1 AND is_venue_addon = TRUE`,
      [EB],
    );

    // 7. Seed 3 cohesive bespoke gallery items (no broken URLs, no repetitive reuse)
    await client.query(
      `DELETE FROM venue_gallery_items
       WHERE tenant_id = $1
         AND id IN (
           'a4000000-0000-4000-8000-000000000004',
           'a4000000-0000-4000-8000-000000000005',
           'a4000000-0000-4000-8000-000000000006',
           'a4000000-0000-4000-8000-000000000007',
           'a4000000-0000-4000-8000-000000000008',
           'a4000000-0000-4000-8000-000000000009'
         )`,
      [EB],
    );

    const galleryData = [
      ['a4000000-0000-4000-8000-000000000001', 'WEDDINGS', 'Heritage Ballroom Wedding Setup', 'Carved timber beams, warm ivory silk drapery, brass chandeliers, and marigold-jasmine floral staging.', 'Nepali wedding stage with marigold and jasmine florals in grand hall', IMG('hero-ballroom.jpg'), 1, true],
      ['a4000000-0000-4000-8000-000000000002', 'RECEPTIONS', 'Sagarmatha Grand Ballroom', 'Soaring pillar-free reception hall accommodating up to 600 seated guests with forest green drapery and crystal chandeliers.', 'Sagarmatha Grand Ballroom reception tablescape', IMG('hall-sagarmatha.jpg'), 2, true],
      ['a4000000-0000-4000-8000-000000000003', 'HALL_INTERIORS', 'Annapurna Crystal Hall', 'Refined medium hall with arched twilight windows overlooking the valley hills for engagements and private dinners.', 'Annapurna Crystal Hall intimate evening seating', IMG('hall-annapurna.jpg'), 3, true],
    ] as const;

    for (const [id, category, title, caption, alt, url, sort, featured] of galleryData) {
      await client.query(
        `INSERT INTO venue_gallery_items (id, tenant_id, category, title, caption, alt_text, image_url, sort_order, is_published, is_featured, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, $9, $10)
         ON CONFLICT (id) DO UPDATE
         SET category = EXCLUDED.category,
             title = EXCLUDED.title,
             caption = EXCLUDED.caption,
             alt_text = EXCLUDED.alt_text,
             image_url = EXCLUDED.image_url,
             sort_order = EXCLUDED.sort_order,
             is_featured = EXCLUDED.is_featured`,
        [id, EB, category, title, caption, alt, url, sort, featured, OWNER],
      );
    }

    // 8. Seed 1 realistic sample WEBSITE inquiry if absent
    await client.query(
      `INSERT INTO venue_inquiries (
         id, tenant_id, branch_id, interested_hall_id, contact_name, phone, email,
         event_type, stage, source, preferred_date_ad, preferred_date_bs, preferred_shift,
         estimated_guests, notes, public_reference, idempotency_key, preferred_contact_method,
         privacy_accepted_at, activity_log
       ) VALUES (
         '82000000-0000-4000-8000-000000000001', $1, $2, $3,
         'Aarav & Meera (Demo Inquiry)', '9800001122', 'demo.inquiry@everestbanquets.demo',
         'WEDDING', 'INQUIRY', 'WEBSITE', '2027-01-29', '2083-10-15', 'EVENING',
         350, 'Interested in Gold package with floral stage backdrop.', 'INQ-2083-DEMO01',
         'seed-phase4-demo-inq-1', 'PHONE', now(),
         '[{"at":"2026-12-26T12:00:00.000Z","text":"Sample website inquiry seeded (INQ-2083-DEMO01)"}]'::jsonb
       ) ON CONFLICT (id) DO NOTHING`,
      [EB, BR_MAIN, HALL_SGB],
    );

    await client.query('COMMIT');
    console.log('[seed-phase4] Everest Banquets public website seeded cleanly.');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
}

seedPhase4().catch((err) => {
  console.error('[seed-phase4] FAILED:', err);
  process.exit(1);
});
