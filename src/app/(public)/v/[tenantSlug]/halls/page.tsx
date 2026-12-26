import Link from 'next/link';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import { Car, Snowflake, Users, Zap } from 'lucide-react';
import { getAuthContext } from '@/lib/auth/session';
import { getPublicHalls, resolvePublishedVenueBySlug } from '@/modules/venue/public-projections';
import { formatNpr } from '@/lib/money';

export const dynamic = 'force-dynamic';

export default async function PublicHallsPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ preview?: string }>;
}) {
  const { tenantSlug } = await params;
  const sp = await searchParams;
  const authCtx = sp.preview === '1' ? await getAuthContext().catch(() => null) : null;
  const venue = await resolvePublishedVenueBySlug(tenantSlug, { preview: sp.preview === '1', authCtx });
  if (!venue) notFound();

  const halls = await getPublicHalls(venue);
  const base = `/v/${venue.tenantSlug}`;

  return (
    <div className="pt-28 pb-24 sm:pt-36">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="max-w-2xl">
          <p className="vp-label text-[#aa8b55]">Spaces &amp; Capacities</p>
          <h1 className="mt-4 font-editorial text-[44px] font-normal leading-[1.06] text-[#1d3029] sm:text-[60px]">
            Halls &amp; Garden Grounds
          </h1>
          <p className="mt-5 text-[15.5px] leading-relaxed text-[#656058]">
            Each hall is configured with dedicated setup buffers, attentive service access, and reliable power backup.
          </p>
        </div>

        <div className="mt-16 space-y-20">
          {halls.map((hall, idx) => (
            <article
              key={hall.id}
              className="grid grid-cols-1 items-center gap-10 border-t border-[#e9dfd0] pt-14 lg:grid-cols-12 lg:gap-14"
            >
              <div className={`lg:col-span-7 ${idx % 2 === 1 ? 'lg:order-2' : ''}`}>
                <Link href={`${base}/halls/${hall.slug}`} className="block overflow-hidden bg-[#e9dfd0]">
                  <div className="relative aspect-[16/10] w-full">
                    <Image
                      src={hall.photoUrls[0] || venue.config.hero.imageUrl}
                      alt={hall.name}
                      fill
                      sizes="(max-width: 1024px) 100vw, 58vw"
                      className="object-cover transition-transform duration-700 hover:scale-[1.02]"
                    />
                  </div>
                </Link>
              </div>
              <div className={`lg:col-span-5 ${idx % 2 === 1 ? 'lg:order-1' : ''}`}>
                <p className="vp-label text-[#aa8b55]">0{idx + 1} · {hall.minCapacity}–{hall.maxCapacity} guests</p>
                <h2 className="mt-3 font-editorial text-[36px] font-normal leading-[1.1] text-[#1d3029]">
                  <Link href={`${base}/halls/${hall.slug}`}>{hall.name}</Link>
                </h2>
                <p className="mt-4 text-[15px] leading-[1.7] text-[#656058]">
                  {hall.summary || hall.description}
                </p>

                <dl className="mt-6 grid grid-cols-2 gap-4 border-y border-[#e9dfd0] py-5 text-[13px]">
                  <div className="flex items-center gap-2 text-[#292724]">
                    <Users className="h-4 w-4 text-[#aa8b55]" />
                    <span>{hall.seatingCapacity ? `${hall.seatingCapacity} seated` : `${hall.maxCapacity} max`}</span>
                  </div>
                  {hall.parkingCapacity && (
                    <div className="flex items-center gap-2 text-[#292724]">
                      <Car className="h-4 w-4 text-[#aa8b55]" />
                      <span>{hall.parkingCapacity} parking bays</span>
                    </div>
                  )}
                  <div className="flex items-center gap-2 text-[#292724]">
                    <Snowflake className="h-4 w-4 text-[#aa8b55]" />
                    <span>{hall.acAvailable ? 'Air-conditioned' : 'Open air'}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[#292724]">
                    <Zap className="h-4 w-4 text-[#aa8b55]" />
                    <span>{hall.generatorAvailable ? 'Generator backup' : 'Standard power'}</span>
                  </div>
                </dl>

                {hall.showBaseRentPublic && hall.baseRentPaisa && (
                  <p className="vp-tabular mt-4 text-[13.5px] font-medium text-[#1d3029]">
                    Indicative base hall rent: NPR {formatNpr(BigInt(hall.baseRentPaisa))} (excl. tax)
                  </p>
                )}

                <div className="mt-7 flex flex-wrap gap-3">
                  <Link
                    href={`${base}/halls/${hall.slug}`}
                    className="inline-flex h-11 items-center bg-[#1d3029] px-6 text-[12px] font-semibold uppercase tracking-[0.09em] text-[#f8f5ef] hover:bg-[#284239]"
                  >
                    View Hall Details
                  </Link>
                  <Link
                    href={`${base}/availability?hall=${hall.id}`}
                    className="inline-flex h-11 items-center border border-[#1d3029] px-6 text-[12px] font-semibold uppercase tracking-[0.09em] text-[#1d3029] hover:bg-[#1d3029] hover:text-[#f8f5ef]"
                  >
                    Check Dates
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
