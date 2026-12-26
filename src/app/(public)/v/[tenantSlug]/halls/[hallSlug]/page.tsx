import Link from 'next/link';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import { ArrowLeft, Car, Check, Snowflake, Users, Zap } from 'lucide-react';
import { getAuthContext } from '@/lib/auth/session';
import { getPublicHallBySlug, resolvePublishedVenueBySlug } from '@/modules/venue/public-projections';
import { formatNpr } from '@/lib/money';

export const dynamic = 'force-dynamic';

export default async function PublicHallDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string; hallSlug: string }>;
  searchParams: Promise<{ preview?: string }>;
}) {
  const { tenantSlug, hallSlug } = await params;
  const sp = await searchParams;
  const authCtx = sp.preview === '1' ? await getAuthContext().catch(() => null) : null;
  const venue = await resolvePublishedVenueBySlug(tenantSlug, { preview: sp.preview === '1', authCtx });
  if (!venue) notFound();

  const hall = await getPublicHallBySlug(venue, hallSlug);
  if (!hall) notFound();

  const base = `/v/${venue.tenantSlug}`;

  return (
    <div className="pt-28 pb-24 sm:pt-36">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <Link
          href={`${base}/halls`}
          className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold uppercase tracking-[0.08em] text-[#656058] hover:text-[#1d3029]"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> All Halls
        </Link>

        <div className="mt-6 max-w-3xl">
          <p className="vp-label text-[#aa8b55]">Venue Space</p>
          <h1 className="mt-3 font-editorial text-[44px] font-normal leading-[1.06] text-[#1d3029] sm:text-[60px]">
            {hall.name}
          </h1>
          <p className="mt-4 text-[16.5px] leading-relaxed text-[#656058]">
            {hall.summary || hall.description}
          </p>
        </div>

        <div className="relative mt-10 aspect-[16/9] w-full overflow-hidden bg-[#e9dfd0]">
          <Image
            src={hall.photoUrls[0] || venue.config.hero.imageUrl}
            alt={hall.name}
            fill
            priority
            sizes="100vw"
            className="object-cover"
          />
        </div>

        <div className="mt-14 grid grid-cols-1 gap-12 lg:grid-cols-12">
          <div className="space-y-10 lg:col-span-7">
            <div>
              <h2 className="font-editorial text-[30px] font-normal text-[#1d3029]">Overview</h2>
              <p className="mt-3 text-[15px] leading-[1.8] text-[#656058]">
                {hall.description || hall.summary}
              </p>
            </div>

            {hall.highlights.length > 0 && (
              <div>
                <h2 className="font-editorial text-[28px] font-normal text-[#1d3029]">Highlights</h2>
                <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {hall.highlights.map((item) => (
                    <li key={item} className="flex items-start gap-2.5 text-[14.5px] text-[#292724]">
                      <Check className="mt-1 h-4 w-4 shrink-0 text-[#aa8b55]" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {hall.facilities.length > 0 && (
              <div>
                <h2 className="font-editorial text-[28px] font-normal text-[#1d3029]">Facilities</h2>
                <div className="mt-4 flex flex-wrap gap-2">
                  {hall.facilities.map((f) => (
                    <span
                      key={f}
                      className="border border-[#e9dfd0] bg-white px-3.5 py-1.5 text-[13px] text-[#292724]"
                    >
                      {f}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <aside className="lg:col-span-5">
            <div className="border border-[#e9dfd0] bg-white p-7 sm:p-8">
              <p className="vp-label text-[#aa8b55]">Specifications</p>
              <dl className="mt-5 divide-y divide-[#e9dfd0] text-[14px]">
                <div className="flex items-center justify-between py-3">
                  <dt className="inline-flex items-center gap-2 text-[#656058]">
                    <Users className="h-4 w-4 text-[#aa8b55]" /> Guest Range
                  </dt>
                  <dd className="vp-tabular font-medium text-[#1d3029]">
                    {hall.minCapacity} – {hall.maxCapacity}
                  </dd>
                </div>
                {hall.seatingCapacity && (
                  <div className="flex items-center justify-between py-3">
                    <dt className="text-[#656058]">Seated Capacity</dt>
                    <dd className="vp-tabular font-medium text-[#1d3029]">{hall.seatingCapacity}</dd>
                  </div>
                )}
                {hall.floatingCapacity && (
                  <div className="flex items-center justify-between py-3">
                    <dt className="text-[#656058]">Floating Capacity</dt>
                    <dd className="vp-tabular font-medium text-[#1d3029]">{hall.floatingCapacity}</dd>
                  </div>
                )}
                {hall.parkingCapacity && (
                  <div className="flex items-center justify-between py-3">
                    <dt className="inline-flex items-center gap-2 text-[#656058]">
                      <Car className="h-4 w-4 text-[#aa8b55]" /> Parking
                    </dt>
                    <dd className="vp-tabular font-medium text-[#1d3029]">{hall.parkingCapacity} vehicles</dd>
                  </div>
                )}
                <div className="flex items-center justify-between py-3">
                  <dt className="inline-flex items-center gap-2 text-[#656058]">
                    <Snowflake className="h-4 w-4 text-[#aa8b55]" /> Climate Control
                  </dt>
                  <dd className="font-medium text-[#1d3029]">{hall.acAvailable ? 'Available' : 'Open air'}</dd>
                </div>
                <div className="flex items-center justify-between py-3">
                  <dt className="inline-flex items-center gap-2 text-[#656058]">
                    <Zap className="h-4 w-4 text-[#aa8b55]" /> Power Backup
                  </dt>
                  <dd className="font-medium text-[#1d3029]">{hall.generatorAvailable ? 'Generator' : 'Standard'}</dd>
                </div>
                <div className="flex items-center justify-between py-3">
                  <dt className="text-[#656058]">Available Shifts</dt>
                  <dd className="text-right text-[13px] font-medium text-[#1d3029]">
                    {hall.supportedShifts.map((s) => s.replace('_', ' ')).join(', ')}
                  </dd>
                </div>
                {hall.showBaseRentPublic && hall.baseRentPaisa && (
                  <div className="flex items-center justify-between py-3">
                    <dt className="text-[#656058]">Indicative Hall Rent</dt>
                    <dd className="vp-tabular font-medium text-[#1d3029]">
                      NPR {formatNpr(BigInt(hall.baseRentPaisa))}
                    </dd>
                  </div>
                )}
              </dl>

              <div className="mt-7 flex flex-col gap-3">
                <Link
                  href={`${base}/availability?hall=${hall.id}`}
                  className="inline-flex h-12 items-center justify-center bg-[#1d3029] text-[12.5px] font-semibold uppercase tracking-[0.1em] text-[#f8f5ef] hover:bg-[#284239]"
                >
                  Check Availability
                </Link>
                <Link
                  href={`${base}/estimator?hall=${hall.id}`}
                  className="inline-flex h-12 items-center justify-center border border-[#1d3029] text-[12.5px] font-semibold uppercase tracking-[0.1em] text-[#1d3029] hover:bg-[#1d3029] hover:text-[#f8f5ef]"
                >
                  Estimate Event Cost
                </Link>
              </div>
              <p className="mt-4 text-[12px] leading-relaxed text-[#656058]">
                Availability and final pricing are subject to confirmation by the venue team.
              </p>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
