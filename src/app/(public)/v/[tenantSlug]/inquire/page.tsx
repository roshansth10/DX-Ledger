import { notFound } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import {
  getPublicAddons,
  getPublicHalls,
  getPublicPackages,
  resolvePublishedVenueBySlug,
} from '@/modules/venue/public-projections';
import { InquiryFormClient } from '@/components/public-venue/inquiry-form-client';

export const dynamic = 'force-dynamic';

export default async function PublicInquirePage({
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

  const [halls, packages, addons] = await Promise.all([
    getPublicHalls(venue),
    getPublicPackages(venue),
    getPublicAddons(venue),
  ]);

  return (
    <div className="pt-28 pb-24 sm:pt-36">
      <div className="mx-auto max-w-3xl px-5 sm:px-8">
        <p className="vp-label text-[#aa8b55]">Booking Inquiry</p>
        <h1 className="mt-4 font-editorial text-[44px] font-normal leading-[1.06] text-[#1d3029] sm:text-[58px]">
          Tell us about your celebration
        </h1>
        <p className="mt-4 text-[15.5px] leading-relaxed text-[#656058]">
          Your inquiry goes directly to our event planning team inside DX Ledger so we can verify availability and send a tailored quotation.
        </p>

        <div className="mt-10">
          <InquiryFormClient
            tenantSlug={venue.tenantSlug}
            halls={halls}
            packages={packages}
            addons={addons}
          />
        </div>
      </div>
    </div>
  );
}
