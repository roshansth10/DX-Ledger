import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Check } from 'lucide-react';
import { getAuthContext } from '@/lib/auth/session';
import {
  getPublicAddons,
  getPublicPackages,
  resolvePublishedVenueBySlug,
} from '@/modules/venue/public-projections';
import { formatNpr } from '@/lib/money';

export const dynamic = 'force-dynamic';

export default async function PublicPackagesPage({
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

  const [packages, addons] = await Promise.all([
    getPublicPackages(venue),
    getPublicAddons(venue),
  ]);
  const base = `/v/${venue.tenantSlug}`;

  return (
    <div className="pt-28 pb-24 sm:pt-36">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <p className="vp-label text-[#aa8b55]">Menus &amp; Packages</p>
            <h1 className="mt-4 font-editorial text-[44px] font-normal leading-[1.06] text-[#1d3029] sm:text-[60px]">
              Curated Dining Packages
            </h1>
            <p className="mt-4 text-[15.5px] leading-relaxed text-[#656058]">
              Published indicative per-plate packages fetched live from our venue catalogue. Menus may be customized during consultation.
            </p>
          </div>
          <Link
            href={`${base}/estimator`}
            className="inline-flex h-12 shrink-0 items-center bg-[#1d3029] px-7 text-[12.5px] font-semibold uppercase tracking-[0.1em] text-[#f8f5ef] hover:bg-[#284239]"
          >
            Calculate Estimate
          </Link>
        </div>

        {/* Package Cards */}
        <div className="mt-14 grid grid-cols-1 gap-8 lg:grid-cols-3">
          {packages.map((pkg) => (
            <div key={pkg.id} className="flex flex-col border border-[#e9dfd0] bg-white p-8">
              <p className="vp-label text-[#aa8b55]">{pkg.tier}</p>
              <h2 className="mt-2 font-editorial text-[34px] font-normal text-[#1d3029]">
                {pkg.name}
              </h2>
              <p className="vp-tabular mt-4 text-[26px] font-medium text-[#1d3029]">
                NPR {formatNpr(BigInt(pkg.perPlatePricePaisa))}
                <span className="ml-1.5 text-[13px] font-normal text-[#656058]">/ plate</span>
              </p>
              <p className="mt-1 text-[12.5px] text-[#656058]">
                Minimum guarantee: {pkg.minGuests} guests · excl. applicable taxes
              </p>
              {pkg.description && (
                <p className="mt-4 text-[14px] leading-relaxed text-[#656058]">{pkg.description}</p>
              )}

              {pkg.includedServices.length > 0 && (
                <div className="mt-6 border-t border-[#e9dfd0] pt-5">
                  <p className="vp-label text-[#656058]">Included Services</p>
                  <ul className="mt-3 space-y-2 text-[13.5px] text-[#292724]">
                    {pkg.includedServices.map((s) => (
                      <li key={s} className="flex items-start gap-2">
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#aa8b55]" />
                        <span>{s}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {pkg.menuSections.length > 0 && (
                <div className="mt-6 flex-1 border-t border-[#e9dfd0] pt-5">
                  <p className="vp-label text-[#656058]">Sample Menu Highlights</p>
                  <div className="mt-3 space-y-4">
                    {pkg.menuSections.map((sec) => (
                      <div key={sec.category}>
                        <p className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[#1d3029]">
                          {sec.category.replace(/_/g, ' ')}
                        </p>
                        <ul className="mt-1.5 space-y-1 text-[13.5px] text-[#656058]">
                          {sec.items.map((it) => (
                            <li key={it.name} className="flex items-center gap-2">
                              <span
                                className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                                  it.isVeg ? 'bg-[#1d6b45]' : 'bg-[#991b1b]'
                                }`}
                                title={it.isVeg ? 'Vegetarian' : 'Non-Vegetarian'}
                              />
                              <span>{it.name}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {pkg.conditions && (
                <p className="mt-6 text-[12px] leading-relaxed text-[#656058]">{pkg.conditions}</p>
              )}

              <Link
                href={`${base}/estimator?package=${pkg.id}`}
                className="mt-7 inline-flex h-11 items-center justify-center border border-[#1d3029] text-[12px] font-semibold uppercase tracking-[0.09em] text-[#1d3029] hover:bg-[#1d3029] hover:text-[#f8f5ef]"
              >
                Estimate with {pkg.tier}
              </Link>
            </div>
          ))}
        </div>

        {/* Accessible Comparison Table */}
        {packages.length > 1 && (
          <div className="mt-20 border-t border-[#e9dfd0] pt-14">
            <h2 className="font-editorial text-[32px] font-normal text-[#1d3029]">
              Package Comparison
            </h2>
            <div className="mt-6 overflow-x-auto border border-[#e9dfd0] bg-white">
              <table className="w-full min-w-[560px] text-left text-[14px]">
                <thead className="border-b border-[#e9dfd0] bg-[#f8f5ef]">
                  <tr>
                    <th className="px-5 py-3.5 font-semibold text-[#1d3029]">Feature</th>
                    {packages.map((p) => (
                      <th key={p.id} className="px-5 py-3.5 font-semibold text-[#1d3029]">
                        {p.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e9dfd0]">
                  <tr>
                    <td className="px-5 py-3.5 text-[#656058]">Indicative Rate / Plate</td>
                    {packages.map((p) => (
                      <td key={p.id} className="vp-tabular px-5 py-3.5 font-medium text-[#1d3029]">
                        NPR {formatNpr(BigInt(p.perPlatePricePaisa))}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-5 py-3.5 text-[#656058]">Minimum Guests</td>
                    {packages.map((p) => (
                      <td key={p.id} className="vp-tabular px-5 py-3.5 text-[#292724]">
                        {p.minGuests} guests
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-5 py-3.5 text-[#656058]">Included Services Count</td>
                    {packages.map((p) => (
                      <td key={p.id} className="vp-tabular px-5 py-3.5 text-[#292724]">
                        {p.includedServices.length}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-5 py-3.5 text-[#656058]">Menu Selections Listed</td>
                    {packages.map((p) => (
                      <td key={p.id} className="vp-tabular px-5 py-3.5 text-[#292724]">
                        {p.menuSections.reduce((sum, s) => sum + s.items.length, 0)} items
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Public Add-ons */}
        {addons.length > 0 && (
          <div className="mt-20 border-t border-[#e9dfd0] pt-14">
            <h2 className="font-editorial text-[32px] font-normal text-[#1d3029]">
              Optional Enhancements &amp; Add-ons
            </h2>
            <div className="mt-8 grid grid-cols-1 gap-x-10 divide-y divide-[#e9dfd0] border-y border-[#e9dfd0] md:grid-cols-2 md:divide-y-0">
              {addons.map((a) => (
                <div key={a.id} className="flex items-start justify-between gap-4 border-b border-[#e9dfd0] py-5">
                  <div>
                    <h3 className="text-[15.5px] font-semibold text-[#1d3029]">{a.name}</h3>
                    {a.description && (
                      <p className="mt-1 text-[13.5px] text-[#656058]">{a.description}</p>
                    )}
                  </div>
                  <div className="vp-tabular shrink-0 text-right">
                    <p className="text-[14.5px] font-medium text-[#1d3029]">
                      NPR {formatNpr(BigInt(a.pricePaisa))}
                    </p>
                    <p className="text-[11.5px] text-[#656058]">
                      {a.pricingMethod.replace(/_/g, ' ').toLowerCase()}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <p className="mt-10 text-[13px] text-[#656058]">
          {venue.config.inquirySettings.taxDisclosureNote}{' '}
          <Link href={`${base}/inquire`} className="font-semibold text-[#1d3029] underline decoration-[#aa8b55] underline-offset-4">
            Request menu customization →
          </Link>
        </p>
      </div>
    </div>
  );
}
