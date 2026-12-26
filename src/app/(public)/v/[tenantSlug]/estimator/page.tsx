import { notFound } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import {
  getPublicAddons,
  getPublicHalls,
  getPublicPackages,
  resolvePublishedVenueBySlug,
} from '@/modules/venue/public-projections';
import { EstimatorClient } from '@/components/public-venue/estimator-client';

export const dynamic = 'force-dynamic';

export default async function PublicEstimatorPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ hall?: string; package?: string; guests?: string; preview?: string }>;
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
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="max-w-2xl">
          <p className="vp-label text-[#aa8b55]">Planning Tool</p>
          <h1 className="mt-4 font-editorial text-[44px] font-normal leading-[1.06] text-[#1d3029] sm:text-[60px]">
            Event Cost Estimator
          </h1>
          <p className="mt-4 text-[15.5px] leading-relaxed text-[#656058]">
            All figures are calculated server-side from our currently published packages and add-ons. Generating an estimate does not create a reservation or tax invoice.
          </p>
        </div>

        <div className="mt-12">
          <EstimatorClient
            tenantSlug={venue.tenantSlug}
            halls={halls}
            packages={packages}
            addons={addons}
            initialHallId={sp.hall ?? ''}
            initialPackageId={sp.package ?? ''}
            initialGuests={Number(sp.guests) || 350}
          />
        </div>
      </div>
    </div>
  );
}
