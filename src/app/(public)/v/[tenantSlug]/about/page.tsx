import Link from 'next/link';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { getAuthContext } from '@/lib/auth/session';
import { resolvePublishedVenueBySlug } from '@/modules/venue/public-projections';
import { Reveal } from '@/components/public-venue/motion-provider';

export const dynamic = 'force-dynamic';

export default async function PublicVenueAboutPage({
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
  const { about, brandName } = venue.config;
  const base = `/v/${venue.tenantSlug}`;

  return (
    <div className="pt-28 pb-24 sm:pt-36">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        {/* Editorial opening header */}
        <div className="max-w-3xl">
          <p className="vp-label text-[#aa8b55]">About {brandName}</p>
          <h1 className="mt-4 font-editorial text-[44px] font-normal leading-[1.06] text-[#1d3029] sm:text-[62px]">
            {about.title || `About ${brandName}`}
          </h1>
          <p className="mt-6 text-[17px] leading-[1.7] text-[#656058]">
            {about.lead}
          </p>
        </div>

        {/* Full-width quiet architectural photograph */}
        <Reveal className="mt-14">
          <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#e9dfd0]">
            <Image
              src={about.imageUrl || venue.config.hero.imageUrl}
              alt={about.imageAlt || brandName}
              fill
              priority
              sizes="100vw"
              className="object-cover"
            />
          </div>
        </Reveal>

        {/* Two-column editorial philosophy */}
        <div className="mt-20 grid grid-cols-1 gap-12 border-t border-[#e9dfd0] pt-14 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <p className="vp-label text-[#aa8b55]">{about.philosophyTitle || 'Philosophy'}</p>
            <h2 className="mt-3 font-editorial text-[34px] font-normal leading-[1.12] text-[#1d3029] sm:text-[42px]">
              Prepared with calm precision
            </h2>
          </div>
          <div className="space-y-5 text-[15.5px] leading-[1.8] text-[#656058] lg:col-span-7">
            <p>{about.story}</p>
            <p>{about.philosophyBody}</p>
          </div>
        </div>

        {/* Planning approach */}
        {about.approachPoints.length > 0 && (
          <div className="mt-20 border-t border-[#e9dfd0] pt-14">
            <p className="vp-label text-[#aa8b55]">Event Planning Approach</p>
            <div className="mt-10 grid grid-cols-1 gap-x-10 gap-y-12 md:grid-cols-2">
              {about.approachPoints.map((pt, i) => (
                <Reveal key={pt.title} delay={i * 0.06} className="border-t border-[#e9dfd0] pt-5">
                  <span className="vp-tabular text-[12px] font-semibold tracking-[0.14em] text-[#aa8b55]">
                    0{i + 1}
                  </span>
                  <h3 className="mt-2 font-editorial text-[28px] font-normal text-[#1d3029]">
                    {pt.title}
                  </h3>
                  <p className="mt-2 text-[14.5px] leading-relaxed text-[#656058]">
                    {pt.description}
                  </p>
                </Reveal>
              ))}
            </div>
          </div>
        )}

        {/* CTA strip */}
        <div className="mt-24 flex flex-col items-start justify-between gap-6 border-t border-[#e9dfd0] pt-12 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-editorial text-[30px] font-normal text-[#1d3029]">
              Plan a visit to explore our spaces
            </h2>
            <p className="mt-1 text-[14px] text-[#656058]">
              Check indicative availability or submit an inquiry directly to our events desk.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              href={`${base}/availability`}
              className="inline-flex h-12 items-center gap-2 bg-[#1d3029] px-6 text-[12.5px] font-semibold uppercase tracking-[0.1em] text-[#f8f5ef] hover:bg-[#284239]"
            >
              Check Availability <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href={`${base}/inquire`}
              className="inline-flex h-12 items-center border border-[#1d3029] px-6 text-[12.5px] font-semibold uppercase tracking-[0.1em] text-[#1d3029] hover:bg-[#1d3029] hover:text-[#f8f5ef]"
            >
              Send Inquiry
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
