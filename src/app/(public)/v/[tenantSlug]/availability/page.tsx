import { notFound } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { formatAdIso, getNepalAdParts } from '@/lib/nepali-date';
import { getPublicHalls, resolvePublishedVenueBySlug } from '@/modules/venue/public-projections';
import { AvailabilityClient } from '@/components/public-venue/availability-client';

export const dynamic = 'force-dynamic';

export default async function PublicAvailabilityPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ date?: string; shift?: string; guests?: string; hall?: string; preview?: string }>;
}) {
  const { tenantSlug } = await params;
  const sp = await searchParams;
  const authCtx = sp.preview === '1' ? await getAuthContext().catch(() => null) : null;
  const venue = await resolvePublishedVenueBySlug(tenantSlug, { preview: sp.preview === '1', authCtx });
  if (!venue) notFound();

  const halls = await getPublicHalls(venue);
  const todayAd = formatAdIso(getNepalAdParts(new Date()));

  return (
    <div className="pt-28 pb-24 sm:pt-36">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="max-w-2xl">
          <p className="vp-label text-[#aa8b55]">Live Schedule</p>
          <h1 className="mt-4 font-editorial text-[44px] font-normal leading-[1.06] text-[#1d3029] sm:text-[60px]">
            Check Availability
          </h1>
          <p className="mt-4 text-[15.5px] leading-relaxed text-[#656058]">
            Check indicative availability across our halls using Bikram Sambat or Gregorian dates. No customer names or private booking details are ever disclosed.
          </p>
        </div>

        <div className="mt-12">
          <AvailabilityClient
            tenantSlug={venue.tenantSlug}
            halls={halls}
            todayAd={todayAd}
            initialDate={sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : todayAd}
            initialShift={sp.shift ?? 'EVENING'}
            initialGuests={Number(sp.guests) || 300}
            initialHallId={sp.hall ?? ''}
          />
        </div>
      </div>
    </div>
  );
}
