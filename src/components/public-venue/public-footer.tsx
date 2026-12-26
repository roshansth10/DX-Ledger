import Link from 'next/link';
import type { WebsiteConfig } from '@/modules/venue/website-config';

export function PublicFooter({
  tenantSlug,
  config,
}: {
  tenantSlug: string;
  config: WebsiteConfig;
}) {
  const base = `/v/${tenantSlug}`;
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-[#e9dfd0] bg-[#1d3029] text-[#f8f5ef]">
      <div className="mx-auto max-w-7xl px-5 py-16 sm:px-8">
        <div className="grid grid-cols-1 gap-12 md:grid-cols-12">
          <div className="md:col-span-5">
            <p className="font-editorial text-[32px] font-medium tracking-[0.01em] text-[#f8f5ef]">
              {config.brandName}
            </p>
            <p className="mt-4 max-w-sm text-[14px] leading-relaxed text-[#e9dfd0]/80">
              {config.tagline}
            </p>
            {config.isDemoShowcase && (
              <p className="mt-5 inline-block border border-[#aa8b55]/50 px-3 py-1.5 text-[11.5px] leading-snug text-[#e9dfd0]/90">
                {config.demoNotice}
              </p>
            )}
          </div>

          <div className="md:col-span-3">
            <p className="vp-label text-[#aa8b55]">Explore</p>
            <ul className="mt-4 space-y-2.5 text-[14px] text-[#e9dfd0]/85">
              <li><Link href={`${base}/about`} className="hover:text-white">About the Venue</Link></li>
              <li><Link href={`${base}/halls`} className="hover:text-white">Halls &amp; Spaces</Link></li>
              <li><Link href={`${base}/packages`} className="hover:text-white">Menus &amp; Packages</Link></li>
              <li><Link href={`${base}/gallery`} className="hover:text-white">Photography Gallery</Link></li>
              <li><Link href={`${base}/availability`} className="hover:text-white">Check Availability</Link></li>
              <li><Link href={`${base}/estimator`} className="hover:text-white">Cost Estimator</Link></li>
            </ul>
          </div>

          <div className="md:col-span-4">
            <p className="vp-label text-[#aa8b55]">Visit &amp; Inquiries</p>
            <div className="mt-4 space-y-2 text-[14px] leading-relaxed text-[#e9dfd0]/85">
              {config.contact.address && <p>{config.contact.address}</p>}
              {config.contact.openingHours && <p>{config.contact.openingHours}</p>}
              {config.contact.phone && (
                <p>
                  <a href={`tel:${config.contact.phone.replace(/[^+\d]/g, '')}`} className="hover:text-white">
                    {config.contact.phone}
                  </a>
                </p>
              )}
              {config.contact.email && (
                <p>
                  <a href={`mailto:${config.contact.email}`} className="hover:text-white">
                    {config.contact.email}
                  </a>
                </p>
              )}
            </div>
            <div className="mt-6">
              <Link
                href={`${base}/inquire`}
                className="inline-flex h-11 items-center border border-[#aa8b55] px-5 text-[12px] font-semibold uppercase tracking-[0.1em] text-[#f8f5ef] transition-colors hover:bg-[#aa8b55] hover:text-[#1d3029]"
              >
                Request a Quotation
              </Link>
            </div>
          </div>
        </div>

        <div className="mt-14 flex flex-col gap-4 border-t border-white/10 pt-8 text-[12.5px] text-[#e9dfd0]/70 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <span>© {year} {config.brandName}</span>
            <Link href={`${base}/privacy`} className="hover:text-white">Privacy Policy</Link>
            <Link href={`${base}/terms`} className="hover:text-white">Terms &amp; Conditions</Link>
          </div>
          <p>
            Designed &amp; Developed by{' '}
            <a
              href="https://dxcreativestudio.com"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#f8f5ef] underline decoration-[#aa8b55] underline-offset-4 hover:text-[#aa8b55]"
            >
              DX Creative Studio
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
