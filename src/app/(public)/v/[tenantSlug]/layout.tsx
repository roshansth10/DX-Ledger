import type { Metadata } from 'next';
import { Cormorant_Garamond, Manrope } from 'next/font/google';
import { notFound } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { resolvePublishedVenueBySlug } from '@/modules/venue/public-projections';
import { PublicHeader } from '@/components/public-venue/public-header';
import { PublicFooter } from '@/components/public-venue/public-footer';
import { PublicMotionProvider } from '@/components/public-venue/motion-provider';
import './public-venue.css';

const cormorant = Cormorant_Garamond({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-editorial',
  display: 'swap',
});

const manrope = Manrope({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-body',
  display: 'swap',
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}): Promise<Metadata> {
  const { tenantSlug } = await params;
  const venue = await resolvePublishedVenueBySlug(tenantSlug);
  if (!venue) {
    return {
      title: 'Venue Not Found',
      robots: { index: false, follow: false },
    };
  }
  const title = venue.config.seo.title || `${venue.config.brandName} — Weddings & Banquets`;
  const description = venue.config.seo.description || venue.config.tagline;
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';

  return {
    title,
    description,
    alternates: { canonical: `${baseUrl}/v/${venue.tenantSlug}` },
    openGraph: {
      title,
      description,
      type: 'website',
      images: venue.config.seo.ogImageUrl ? [{ url: venue.config.seo.ogImageUrl }] : [],
    },
    robots: venue.noindex ? { index: false, follow: false } : { index: true, follow: true },
  };
}

export default async function PublicVenueLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const authCtx = await getAuthContext().catch(() => null);
  const venue = await resolvePublishedVenueBySlug(tenantSlug, {
    preview: true,
    authCtx,
  });

  if (!venue) notFound();

  const themeVars = {
    '--vp-ivory': venue.config.theme.ivory,
    '--vp-forest': venue.config.theme.forest,
    '--vp-gold': venue.config.theme.gold,
    '--vp-charcoal': venue.config.theme.charcoal,
    '--vp-sand': venue.config.theme.sand,
  } as React.CSSProperties;

  return (
    <div
      className={`${cormorant.variable} ${manrope.variable} venue-public-theme min-h-screen flex flex-col`}
      style={themeVars}
    >
      <PublicMotionProvider>
        <PublicHeader
          tenantSlug={venue.tenantSlug}
          brandName={venue.config.brandName}
          phone={venue.config.contact.phone}
          isPreview={venue.isPreview}
        />
        <main className="flex-1">{children}</main>
        <PublicFooter tenantSlug={venue.tenantSlug} config={venue.config} />
      </PublicMotionProvider>
    </div>
  );
}
