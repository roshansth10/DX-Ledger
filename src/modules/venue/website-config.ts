import { z } from 'zod';

export const GALLERY_CATEGORIES = [
  'WEDDINGS',
  'RECEPTIONS',
  'HALL_INTERIORS',
  'GARDEN_EVENTS',
  'DECORATION',
  'FOOD',
  'CORPORATE',
] as const;

export type GalleryCategoryKey = (typeof GALLERY_CATEGORIES)[number];

export const GALLERY_CATEGORY_LABELS: Record<GalleryCategoryKey, string> = {
  WEDDINGS: 'Weddings',
  RECEPTIONS: 'Receptions',
  HALL_INTERIORS: 'Hall Interiors',
  GARDEN_EVENTS: 'Garden Events',
  DECORATION: 'Decoration',
  FOOD: 'Food & Culinary',
  CORPORATE: 'Corporate Events',
};

export const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const websiteConfigSchema = z.object({
  brandName: z.string().trim().min(2).max(120),
  tagline: z.string().trim().max(180).default(''),
  logoUrl: z.string().trim().max(500).nullable().optional(),
  isDemoShowcase: z.boolean().default(true),
  demoNotice: z.string().trim().max(240).default('Demonstration venue showcase — fictional business data.'),
  theme: z
    .object({
      ivory: hexColorSchema.default('#F8F5EF'),
      forest: hexColorSchema.default('#1D3029'),
      gold: hexColorSchema.default('#AA8B55'),
      charcoal: hexColorSchema.default('#292724'),
      sand: hexColorSchema.default('#E9DFD0'),
    })
    .default({
      ivory: '#F8F5EF',
      forest: '#1D3029',
      gold: '#AA8B55',
      charcoal: '#292724',
      sand: '#E9DFD0',
    }),
  hero: z.object({
    eyebrow: z.string().trim().max(80).default(''),
    headline: z.string().trim().min(2).max(160),
    subheadline: z.string().trim().max(320).default(''),
    imageUrl: z.string().trim().min(1).max(500),
    imageAlt: z.string().trim().max(200).default('Venue ballroom interior'),
    primaryCtaLabel: z.string().trim().max(50).default('Explore Our Venue'),
    secondaryCtaLabel: z.string().trim().max(50).default('Check Availability'),
  }),
  intro: z.object({
    eyebrow: z.string().trim().max(80).default(''),
    title: z.string().trim().max(160).default(''),
    body: z.string().trim().max(1200).default(''),
    imageUrl: z.string().trim().max(500).default(''),
    imageAlt: z.string().trim().max(200).default(''),
  }),
  about: z.object({
    title: z.string().trim().max(160).default(''),
    lead: z.string().trim().max(500).default(''),
    story: z.string().trim().max(2000).default(''),
    philosophyTitle: z.string().trim().max(120).default('Hospitality Philosophy'),
    philosophyBody: z.string().trim().max(1200).default(''),
    approachPoints: z
      .array(z.object({ title: z.string().trim().max(80), description: z.string().trim().max(320) }))
      .max(6)
      .default([]),
    imageUrl: z.string().trim().max(500).default(''),
    imageAlt: z.string().trim().max(200).default(''),
  }),
  celebrations: z
    .array(
      z.object({
        title: z.string().trim().max(80),
        description: z.string().trim().max(240),
        imageUrl: z.string().trim().max(500).optional(),
      }),
    )
    .max(8)
    .default([]),
  contact: z.object({
    phone: z.string().trim().max(60).default(''),
    whatsapp: z.string().trim().max(40).default(''),
    email: z.string().trim().max(120).default(''),
    address: z.string().trim().max(240).default(''),
    openingHours: z.string().trim().max(240).default(''),
    mapEmbedUrl: z.string().trim().max(600).nullable().optional(),
    instagramUrl: z.string().trim().max(300).optional().default(''),
    facebookUrl: z.string().trim().max(300).optional().default(''),
  }),
  inquirySettings: z
    .object({
      maxAvailabilityDaysAhead: z.number().int().min(30).max(730).default(365),
      estimateVatRateBps: z.number().int().min(0).max(3000).default(1300),
      showEstimatedVat: z.boolean().default(true),
      taxDisclosureNote: z
        .string()
        .trim()
        .max(400)
        .default('Prices shown exclude 13% VAT unless noted otherwise. Final quotation is subject to venue confirmation.'),
    })
    .default({
      maxAvailabilityDaysAhead: 365,
      estimateVatRateBps: 1300,
      showEstimatedVat: true,
      taxDisclosureNote:
        'Prices shown exclude 13% VAT unless noted otherwise. Final quotation is subject to venue confirmation.',
    }),
  legal: z
    .object({
      privacyTitle: z.string().trim().max(120).default('Privacy Policy'),
      privacyBody: z.string().trim().max(4000).default(''),
      termsTitle: z.string().trim().max(120).default('Terms & Conditions'),
      termsBody: z.string().trim().max(4000).default(''),
    })
    .default({
      privacyTitle: 'Privacy Policy',
      privacyBody: '',
      termsTitle: 'Terms & Conditions',
      termsBody: '',
    }),
  seo: z
    .object({
      title: z.string().trim().max(120).default(''),
      description: z.string().trim().max(260).default(''),
      ogImageUrl: z.string().trim().max(500).optional().default(''),
    })
    .default({
      title: '',
      description: '',
      ogImageUrl: '',
    }),
});

export type WebsiteConfig = z.infer<typeof websiteConfigSchema>;

/**
 * Strips HTML tags and control characters from anonymous plain-text inputs.
 */
export function sanitizePlainText(input: string | null | undefined, maxLen = 1000): string {
  if (!input) return '';
  return input
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

/**
 * Validates that an image URL is either a safe relative app path or HTTPS URL.
 */
export function isSafePublicUrl(url: string | null | undefined): boolean {
  if (!url) return true;
  if (url.startsWith('/')) return !url.startsWith('//');
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function buildDefaultWebsiteConfig(brandName: string): WebsiteConfig {
  return websiteConfigSchema.parse({
    brandName,
    tagline: 'Thoughtfully composed spaces for memorable celebrations.',
    isDemoShowcase: true,
    demoNotice: 'Demonstration venue showcase — fictional business data for preview purposes.',
    hero: {
      eyebrow: 'Kathmandu, Nepal',
      headline: brandName,
      subheadline: 'Refined banquet halls, garden celebrations, and attentive hospitality.',
      imageUrl: '/demo-venues/everest-banquets/hero-ballroom.jpg',
      imageAlt: `${brandName} grand banquet hall`,
      primaryCtaLabel: 'Explore Our Venue',
      secondaryCtaLabel: 'Check Availability',
    },
    intro: {
      eyebrow: 'The Venue',
      title: 'Designed for graceful gatherings',
      body: 'Every detail is planned with quiet care — from flexible hall configurations and seasonal menus to seamless event execution.',
      imageUrl: '/demo-venues/everest-banquets/hero-ballroom.jpg',
      imageAlt: `${brandName} interior`,
    },
    about: {
      title: `About ${brandName}`,
      lead: 'An independent hospitality venue built around calm service and flexible event design.',
      story: 'This showcase demonstrates how DX Ledger connects a venue website directly to live availability, menu packages, cost estimation, and internal CRM workflows.',
      approachPoints: [],
      imageUrl: '/demo-venues/everest-banquets/hero-ballroom.jpg',
      imageAlt: `${brandName} venue view`,
    },
    celebrations: [],
    contact: {
      phone: '',
      whatsapp: '',
      email: '',
      address: '',
      openingHours: 'Daily, 09:00 – 20:00',
      instagramUrl: '',
      facebookUrl: '',
    },
    legal: {
      privacyTitle: 'Privacy Policy',
      privacyBody:
        'Information submitted through this inquiry form is used exclusively by the venue team to check date availability and prepare your requested quotation.',
      termsTitle: 'Terms & Conditions',
      termsBody:
        'Availability checks and cost estimates are indicative only and do not constitute a confirmed booking, tax invoice, or payment obligation.',
    },
    seo: {
      title: `${brandName} — Weddings & Banquets`,
      description: `Explore halls, packages, live availability, and event estimates at ${brandName}.`,
      ogImageUrl: '/demo-venues/everest-banquets/hero-ballroom.jpg',
    },
  });
}
