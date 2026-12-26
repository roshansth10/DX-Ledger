import Link from 'next/link';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import { ArrowRight, Calendar, Users } from 'lucide-react';
import { getAuthContext } from '@/lib/auth/session';
import {
  getPublicVenueOverview,
  resolvePublishedVenueBySlug,
} from '@/modules/venue/public-projections';
import { formatNpr } from '@/lib/money';
import { HeroParallax, Reveal } from '@/components/public-venue/motion-provider';

export const dynamic = 'force-dynamic';

export default async function PublicVenueHomePage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ preview?: string }>;
}) {
  const { tenantSlug } = await params;
  const sp = await searchParams;
  const authCtx = sp.preview === '1' ? await getAuthContext().catch(() => null) : null;
  const venue = await resolvePublishedVenueBySlug(tenantSlug, {
    preview: sp.preview === '1',
    authCtx,
  });
  if (!venue) notFound();

  const data = await getPublicVenueOverview(venue);
  const { config } = venue;
  const base = `/v/${venue.tenantSlug}`;

  return (
    <div>
      {/* 1. Full-Bleed Cinematic Hero */}
      <section className="relative flex min-h-[90svh] items-end overflow-hidden bg-[#1d3029] text-[#f8f5ef]">
        <HeroParallax className="absolute inset-0">
          <Image
            src={config.hero.imageUrl}
            alt={config.hero.imageAlt || config.brandName}
            fill
            priority
            sizes="100vw"
            className="object-cover object-center opacity-80"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#1d3029]/90 via-[#1d3029]/35 to-[#1d3029]/45" />
        </HeroParallax>

        <div className="relative z-10 mx-auto w-full max-w-7xl px-5 pb-16 pt-36 sm:px-8 sm:pb-24">
          {config.hero.eyebrow && (
            <p className="vp-label text-[#e9dfd0]/90">{config.hero.eyebrow}</p>
          )}
          <h1 className="mt-4 max-w-3xl font-editorial text-[46px] font-normal leading-[1.04] tracking-[-0.015em] text-[#f8f5ef] sm:text-[66px] lg:text-[78px]">
            {config.hero.headline}
          </h1>
          <p className="mt-6 max-w-xl text-[15.5px] leading-relaxed text-[#e9dfd0]/90 sm:text-[17px]">
            {config.hero.subheadline}
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-4">
            <Link
              href={`${base}/availability`}
              className="inline-flex h-12 items-center gap-2 bg-[#f8f5ef] px-7 text-[12.5px] font-semibold uppercase tracking-[0.1em] text-[#1d3029] transition-colors hover:bg-[#e9dfd0]"
            >
              {config.hero.secondaryCtaLabel}
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href={`${base}/halls`}
              className="inline-flex h-12 items-center border border-[#f8f5ef]/60 px-7 text-[12.5px] font-semibold uppercase tracking-[0.1em] text-[#f8f5ef] transition-colors hover:border-[#f8f5ef] hover:bg-white/10"
            >
              {config.hero.primaryCtaLabel}
            </Link>
          </div>
        </div>
      </section>

      {/* 2. Compact Availability Quick Bar */}
      <section className="border-b border-[#e9dfd0] bg-[#f8f5ef]">
        <div className="mx-auto max-w-7xl px-5 py-8 sm:px-8">
          <form
            action={`${base}/availability`}
            method="GET"
            className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-end"
          >
            <div className="md:col-span-3">
              <label htmlFor="quick-date" className="vp-label block text-[#656058]">
                Preferred Date
              </label>
              <input
                id="quick-date"
                name="date"
                type="date"
                className="mt-2 h-11 w-full border border-[#e9dfd0] bg-white px-3 text-[14px] text-[#292724]"
              />
            </div>
            <div className="md:col-span-3">
              <label htmlFor="quick-shift" className="vp-label block text-[#656058]">
                Shift
              </label>
              <select
                id="quick-shift"
                name="shift"
                defaultValue="EVENING"
                className="mt-2 h-11 w-full border border-[#e9dfd0] bg-white px-3 text-[14px] text-[#292724]"
              >
                <option value="MORNING">Morning</option>
                <option value="DAY">Day</option>
                <option value="EVENING">Evening</option>
                <option value="FULL_DAY">Full Day</option>
              </select>
            </div>
            <div className="md:col-span-3">
              <label htmlFor="quick-guests" className="vp-label block text-[#656058]">
                Estimated Guests
              </label>
              <input
                id="quick-guests"
                name="guests"
                type="number"
                min={20}
                max={2000}
                defaultValue={300}
                className="vp-tabular mt-2 h-11 w-full border border-[#e9dfd0] bg-white px-3 text-[14px] text-[#292724]"
              />
            </div>
            <div className="md:col-span-3">
              <button
                type="submit"
                className="inline-flex h-11 w-full items-center justify-center gap-2 bg-[#1d3029] px-6 text-[12.5px] font-semibold uppercase tracking-[0.1em] text-[#f8f5ef] transition-colors hover:bg-[#284239] cursor-pointer"
              >
                <Calendar className="h-4 w-4" />
                Check Dates
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* 3. Editorial Venue Introduction */}
      <section className="mx-auto max-w-7xl px-5 py-20 sm:px-8 sm:py-28">
        <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-16">
          <Reveal className="lg:col-span-5">
            {config.intro.eyebrow && (
              <p className="vp-label text-[#aa8b55]">{config.intro.eyebrow}</p>
            )}
            <h2 className="mt-4 font-editorial text-[36px] font-normal leading-[1.12] text-[#1d3029] sm:text-[46px]">
              {config.intro.title}
            </h2>
            <p className="mt-6 text-[15.5px] leading-[1.75] text-[#656058]">
              {config.intro.body}
            </p>
            <div className="mt-8 flex items-center gap-6">
              <Link
                href={`${base}/about`}
                className="inline-flex items-center gap-2 text-[13px] font-semibold uppercase tracking-[0.1em] text-[#1d3029] underline decoration-[#aa8b55] underline-offset-8 hover:text-[#aa8b55]"
              >
                Our Story &amp; Approach
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </Reveal>
          <Reveal delay={0.12} className="lg:col-span-7">
            <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#e9dfd0]">
              <Image
                src={config.intro.imageUrl || config.hero.imageUrl}
                alt={config.intro.imageAlt || config.brandName}
                fill
                loading="eager"
                sizes="(max-width: 1024px) 100vw, 58vw"
                className="object-cover"
              />
            </div>
          </Reveal>
        </div>
      </section>

      {/* 4. Published Halls Showcase (DB-Driven) */}
      <section className="border-y border-[#e9dfd0] bg-white py-20 sm:py-28">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="vp-label text-[#aa8b55]">Spaces</p>
              <h2 className="mt-3 font-editorial text-[36px] font-normal leading-[1.1] text-[#1d3029] sm:text-[46px]">
                Halls &amp; Garden Grounds
              </h2>
            </div>
            <Link
              href={`${base}/halls`}
              className="inline-flex items-center gap-2 text-[13px] font-semibold uppercase tracking-[0.08em] text-[#1d3029] underline decoration-[#aa8b55] underline-offset-8"
            >
              Compare All Halls <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mt-14 grid grid-cols-1 gap-10 lg:grid-cols-3">
            {data.halls.map((hall, idx) => (
              <Reveal key={hall.id} delay={idx * 0.08} className="group flex flex-col">
                <Link href={`${base}/halls/${hall.slug}`} className="block overflow-hidden bg-[#e9dfd0]">
                  <div className="relative aspect-[4/3] w-full">
                    <Image
                      src={hall.photoUrls[0] || config.hero.imageUrl}
                      alt={hall.name}
                      fill
                      loading="eager"
                      sizes="(max-width: 1024px) 100vw, 33vw"
                      className="object-cover transition-transform duration-700 group-hover:scale-[1.03]"
                    />
                  </div>
                </Link>
                <div className="mt-5 flex flex-1 flex-col border-b border-[#e9dfd0] pb-6">
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="font-editorial text-[27px] font-normal text-[#1d3029]">
                      <Link href={`${base}/halls/${hall.slug}`}>{hall.name}</Link>
                    </h3>
                    <span className="vp-tabular inline-flex shrink-0 items-center gap-1 text-[12.5px] font-medium text-[#656058]">
                      <Users className="h-3.5 w-3.5 text-[#aa8b55]" />
                      {hall.minCapacity}–{hall.maxCapacity}
                    </span>
                  </div>
                  <p className="mt-2.5 flex-1 text-[14px] leading-relaxed text-[#656058]">
                    {hall.summary || hall.description}
                  </p>
                  <div className="mt-5 flex items-center justify-between">
                    <span className="text-[12px] text-[#656058]">
                      {[
                        hall.acAvailable ? 'Air-conditioned' : null,
                        hall.parkingCapacity ? `${hall.parkingCapacity} parking` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                    <Link
                      href={`${base}/halls/${hall.slug}`}
                      className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[#1d3029] hover:text-[#aa8b55]"
                    >
                      Explore →
                    </Link>
                  </div>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* 5. Celebrations Editorial Band */}
      {config.celebrations.length > 0 && (
        <section className="mx-auto max-w-7xl px-5 py-20 sm:px-8 sm:py-28">
          <div className="max-w-2xl">
            <p className="vp-label text-[#aa8b55]">Occasions</p>
            <h2 className="mt-3 font-editorial text-[36px] font-normal leading-[1.1] text-[#1d3029] sm:text-[46px]">
              Composed for every chapter
            </h2>
          </div>
          <div className="mt-12 divide-y divide-[#e9dfd0] border-y border-[#e9dfd0]">
            {config.celebrations.map((c) => (
              <div
                key={c.title}
                className="grid grid-cols-1 gap-4 py-7 md:grid-cols-12 md:items-center"
              >
                <h3 className="font-editorial text-[28px] font-normal text-[#1d3029] md:col-span-4">
                  {c.title}
                </h3>
                <p className="text-[14.5px] leading-relaxed text-[#656058] md:col-span-6">
                  {c.description}
                </p>
                <div className="md:col-span-2 md:text-right">
                  <Link
                    href={`${base}/inquire`}
                    className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[#1d3029] hover:text-[#aa8b55]"
                  >
                    Inquire →
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 6. Published Packages Preview */}
      <section className="border-t border-[#e9dfd0] bg-[#1d3029] py-20 text-[#f8f5ef] sm:py-28">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="vp-label text-[#aa8b55]">Culinary &amp; Packages</p>
              <h2 className="mt-3 font-editorial text-[36px] font-normal leading-[1.1] sm:text-[46px]">
                Indicative Banquet Packages
              </h2>
            </div>
            <Link
              href={`${base}/estimator`}
              className="inline-flex h-11 items-center border border-[#aa8b55] px-6 text-[12px] font-semibold uppercase tracking-[0.1em] text-[#f8f5ef] transition-colors hover:bg-[#aa8b55] hover:text-[#1d3029]"
            >
              Open Cost Estimator
            </Link>
          </div>

          <div className="mt-14 grid grid-cols-1 gap-px bg-white/15 md:grid-cols-3">
            {data.packages.slice(0, 3).map((pkg) => (
              <div key={pkg.id} className="flex flex-col bg-[#1d3029] p-8 sm:p-10">
                <p className="vp-label text-[#aa8b55]">{pkg.tier}</p>
                <h3 className="mt-3 font-editorial text-[30px] font-normal text-[#f8f5ef]">
                  {pkg.name}
                </h3>
                <p className="vp-tabular mt-4 text-[22px] font-light text-[#e9dfd0]">
                  NPR {formatNpr(BigInt(pkg.perPlatePricePaisa))}
                  <span className="ml-1.5 text-[13px] text-[#e9dfd0]/65">/ plate</span>
                </p>
                <p className="mt-1 text-[12.5px] text-[#e9dfd0]/65">
                  Minimum guarantee: {pkg.minGuests} guests · excl. applicable taxes
                </p>
                <p className="mt-5 flex-1 text-[14px] leading-relaxed text-[#e9dfd0]/80">
                  {pkg.description}
                </p>
                <Link
                  href={`${base}/packages`}
                  className="mt-8 inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.09em] text-[#e9dfd0] hover:text-[#aa8b55]"
                >
                  View Full Menu <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            ))}
          </div>
          <p className="mt-6 text-[12.5px] text-[#e9dfd0]/65">
            {config.inquirySettings.taxDisclosureNote}
          </p>
        </div>
      </section>

      {/* 7. Curated Editorial Gallery Strip */}
      {data.featuredGallery.length > 0 && (
        <section className="mx-auto max-w-7xl px-5 py-20 sm:px-8 sm:py-28">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="vp-label text-[#aa8b55]">Atmosphere</p>
              <h2 className="mt-3 font-editorial text-[36px] font-normal leading-[1.1] text-[#1d3029] sm:text-[46px]">
                Selected Moments
              </h2>
            </div>
            <Link
              href={`${base}/gallery`}
              className="inline-flex items-center gap-2 text-[13px] font-semibold uppercase tracking-[0.08em] text-[#1d3029] underline decoration-[#aa8b55] underline-offset-8"
            >
              View Full Gallery ({data.galleryCount}) <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="mt-12 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {data.featuredGallery.slice(0, 6).map((item, i) => (
              <Reveal key={item.id} delay={i * 0.05}>
                <Link href={`${base}/gallery`} className="group block overflow-hidden bg-[#e9dfd0]">
                  <div className="relative aspect-[4/3] w-full">
                    <Image
                      src={item.imageUrl}
                      alt={item.altText}
                      fill
                      loading="eager"
                      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                      className="object-cover transition-transform duration-700 group-hover:scale-[1.03]"
                    />
                  </div>
                </Link>
                <p className="mt-2.5 text-[13px] font-medium text-[#292724]">{item.title}</p>
              </Reveal>
            ))}
          </div>
        </section>
      )}

      {/* 8. Contact / Consultation CTA */}
      <section className="border-t border-[#e9dfd0] bg-[#e9dfd0]/55 py-20 sm:py-24">
        <div className="mx-auto max-w-3xl px-5 text-center sm:px-8">
          <p className="vp-label text-[#aa8b55]">Begin Planning</p>
          <h2 className="mt-4 font-editorial text-[38px] font-normal leading-[1.1] text-[#1d3029] sm:text-[52px]">
            Arrange a private visit or custom quotation
          </h2>
          <p className="mx-auto mt-5 max-w-xl text-[15px] leading-relaxed text-[#656058]">
            Share your preferred date, guest count, and package preferences. Our event team will confirm availability directly and prepare a written estimate.
          </p>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-4">
            <Link
              href={`${base}/inquire`}
              className="inline-flex h-12 items-center bg-[#1d3029] px-8 text-[12.5px] font-semibold uppercase tracking-[0.1em] text-[#f8f5ef] transition-colors hover:bg-[#284239]"
            >
              Send an Inquiry
            </Link>
            <Link
              href={`${base}/estimator`}
              className="inline-flex h-12 items-center border border-[#1d3029] px-8 text-[12.5px] font-semibold uppercase tracking-[0.1em] text-[#1d3029] transition-colors hover:bg-[#1d3029] hover:text-[#f8f5ef]"
            >
              Estimate Event Cost
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
