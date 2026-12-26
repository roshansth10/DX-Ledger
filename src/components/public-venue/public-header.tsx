'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu, Phone, X } from 'lucide-react';

interface PublicHeaderProps {
  tenantSlug: string;
  brandName: string;
  phone: string;
  isPreview: boolean;
}

export function PublicHeader({ tenantSlug, brandName, phone, isPreview }: PublicHeaderProps) {
  const pathname = usePathname();
  const base = `/v/${tenantSlug}`;
  const isHome = pathname === base || pathname === `${base}/`;
  const [scrolled, setScrolled] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);

  React.useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  React.useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const solid = !isHome || scrolled || mobileOpen;

  const links = [
    { href: `${base}`, label: 'Home' },
    { href: `${base}/about`, label: 'About' },
    { href: `${base}/halls`, label: 'Halls' },
    { href: `${base}/packages`, label: 'Packages' },
    { href: `${base}/gallery`, label: 'Gallery' },
    { href: `${base}/contact`, label: 'Contact' },
  ];

  const telHref = phone ? `tel:${phone.replace(/[^+\d]/g, '')}` : null;

  return (
    <>
      {isPreview && (
        <div className="bg-[#aa8b55] px-4 py-1.5 text-center text-[11.5px] font-medium tracking-wide text-[#1d3029]">
          Draft Preview Mode — Unpublished changes are visible only to authorized venue staff.
        </div>
      )}
      <header
        className={`fixed inset-x-0 z-40 transition-colors duration-300 ${
          isPreview ? 'top-[28px]' : 'top-0'
        } ${
          solid
            ? 'border-b border-[#e9dfd0] bg-[#f8f5ef]/95 text-[#292724] backdrop-blur-sm'
            : 'border-b border-white/15 bg-gradient-to-b from-[#1d3029]/65 to-transparent text-[#f8f5ef]'
        }`}
      >
        <div className="mx-auto flex h-20 max-w-7xl items-center justify-between px-5 sm:px-8">
          <Link
            href={base}
            className="font-editorial text-[24px] font-medium tracking-[0.02em] sm:text-[26px]"
          >
            {brandName}
          </Link>

          <nav aria-label="Primary navigation" className="hidden items-center gap-7 lg:flex">
            {links.map((l) => {
              const active = pathname === l.href;
              return (
                <Link
                  key={l.href}
                  href={l.href}
                  className={`text-[13px] font-medium tracking-[0.04em] transition-opacity ${
                    active
                      ? solid
                        ? 'text-[#1d3029] underline decoration-[#aa8b55] underline-offset-8'
                        : 'text-white underline decoration-[#aa8b55] underline-offset-8'
                      : 'opacity-85 hover:opacity-100'
                  }`}
                >
                  {l.label}
                </Link>
              );
            })}
          </nav>

          <div className="hidden items-center gap-4 lg:flex">
            {telHref && phone && (
              <a
                href={telHref}
                className="inline-flex items-center gap-1.5 text-[12.5px] font-medium opacity-85 hover:opacity-100"
              >
                <Phone className="h-3.5 w-3.5" />
                <span>Call</span>
              </a>
            )}
            <Link
              href={`${base}/availability`}
              className={`inline-flex h-10 items-center px-5 text-[12.5px] font-semibold tracking-[0.06em] uppercase transition-colors ${
                solid
                  ? 'bg-[#1d3029] text-[#f8f5ef] hover:bg-[#284239]'
                  : 'bg-[#f8f5ef] text-[#1d3029] hover:bg-[#e9dfd0]'
              }`}
            >
              Check Availability
            </Link>
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen((o) => !o)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="inline-flex h-11 w-11 items-center justify-center lg:hidden"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="border-t border-[#e9dfd0] bg-[#f8f5ef] px-5 pb-6 pt-4 text-[#292724] lg:hidden">
            <nav aria-label="Mobile navigation" className="flex flex-col divide-y divide-[#e9dfd0]">
              {links.map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  className="py-3.5 text-[15px] font-medium tracking-[0.02em]"
                >
                  {l.label}
                </Link>
              ))}
              <Link
                href={`${base}/estimator`}
                className="py-3.5 text-[15px] font-medium tracking-[0.02em]"
              >
                Cost Estimator
              </Link>
            </nav>
            <div className="mt-5 flex flex-col gap-3">
              <Link
                href={`${base}/availability`}
                className="inline-flex h-12 items-center justify-center bg-[#1d3029] text-[13px] font-semibold uppercase tracking-[0.08em] text-[#f8f5ef]"
              >
                Check Availability
              </Link>
              <Link
                href={`${base}/inquire`}
                className="inline-flex h-12 items-center justify-center border border-[#1d3029] text-[13px] font-semibold uppercase tracking-[0.08em] text-[#1d3029]"
              >
                Send Inquiry
              </Link>
            </div>
          </div>
        )}
      </header>
    </>
  );
}
