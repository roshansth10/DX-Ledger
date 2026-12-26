import { notFound } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { getPublicGallery, resolvePublishedVenueBySlug } from '@/modules/venue/public-projections';
import { PublicGalleryClient } from '@/components/public-venue/gallery-client';

export const dynamic = 'force-dynamic';

export default async function PublicGalleryPage({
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

  const items = await getPublicGallery(venue);

  return (
    <div className="pt-28 pb-24 sm:pt-36">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="max-w-2xl">
          <p className="vp-label text-[#aa8b55]">Photography</p>
          <h1 className="mt-4 font-editorial text-[44px] font-normal leading-[1.06] text-[#1d3029] sm:text-[60px]">
            Gallery
          </h1>
          <p className="mt-4 text-[15.5px] leading-relaxed text-[#656058]">
            Representative demonstration imagery depicting weddings, receptions, hall interiors, garden evenings, culinary presentations, and corporate gatherings.
          </p>
        </div>

        <div className="mt-12">
          <PublicGalleryClient items={items} />
        </div>
      </div>
    </div>
  );
}
