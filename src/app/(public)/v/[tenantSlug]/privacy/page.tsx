import { notFound } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { resolvePublishedVenueBySlug } from '@/modules/venue/public-projections';

export const dynamic = 'force-dynamic';

export default async function PublicPrivacyPage({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const authCtx = await getAuthContext().catch(() => null);
  const venue = await resolvePublishedVenueBySlug(tenantSlug, { preview: true, authCtx });
  if (!venue) notFound();

  return (
    <div className="pt-28 pb-24 sm:pt-36">
      <div className="mx-auto max-w-3xl px-5 sm:px-8">
        <p className="vp-label text-[#aa8b55]">{venue.config.brandName}</p>
        <h1 className="mt-3 font-editorial text-[42px] font-normal text-[#1d3029]">
          {venue.config.legal.privacyTitle}
        </h1>
        <div className="mt-8 whitespace-pre-line border-t border-[#e9dfd0] pt-8 text-[15px] leading-[1.85] text-[#656058]">
          {venue.config.legal.privacyBody}
        </div>
      </div>
    </div>
  );
}
