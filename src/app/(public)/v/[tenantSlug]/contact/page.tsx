import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Clock, Mail, MapPin, MessageCircle, Phone } from 'lucide-react';
import { getAuthContext } from '@/lib/auth/session';
import { resolvePublishedVenueBySlug } from '@/modules/venue/public-projections';

export const dynamic = 'force-dynamic';

export default async function PublicContactPage({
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

  const { contact, brandName } = venue.config;
  const base = `/v/${venue.tenantSlug}`;
  const telHref = contact.phone ? `tel:${contact.phone.replace(/[^+\d]/g, '')}` : null;
  const waDigits = contact.whatsapp ? contact.whatsapp.replace(/\D+/g, '') : '';
  const waHref = waDigits
    ? `https://wa.me/${waDigits}?text=${encodeURIComponent(`Hello ${brandName}, I would like to inquire about venue availability.`)}`
    : null;

  return (
    <div className="pt-28 pb-24 sm:pt-36">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="max-w-2xl">
          <p className="vp-label text-[#aa8b55]">Contact</p>
          <h1 className="mt-4 font-editorial text-[44px] font-normal leading-[1.06] text-[#1d3029] sm:text-[60px]">
            Plan a visit or reach our team
          </h1>
          <p className="mt-4 text-[15.5px] leading-relaxed text-[#656058]">
            Submit an inquiry directly into our event desk, or reach out during consultation hours to schedule a private walkthrough.
          </p>
        </div>

        <div className="mt-14 grid grid-cols-1 gap-10 lg:grid-cols-12">
          <div className="space-y-6 border-t border-[#e9dfd0] pt-8 lg:col-span-5">
            {contact.address && (
              <div className="flex items-start gap-3">
                <MapPin className="mt-1 h-4 w-4 shrink-0 text-[#aa8b55]" />
                <div>
                  <p className="vp-label text-[#656058]">Address</p>
                  <p className="mt-1 text-[15px] text-[#292724]">{contact.address}</p>
                </div>
              </div>
            )}
            {contact.openingHours && (
              <div className="flex items-start gap-3">
                <Clock className="mt-1 h-4 w-4 shrink-0 text-[#aa8b55]" />
                <div>
                  <p className="vp-label text-[#656058]">Consultation Hours</p>
                  <p className="mt-1 text-[15px] text-[#292724]">{contact.openingHours}</p>
                </div>
              </div>
            )}
            {contact.phone && telHref && (
              <div className="flex items-start gap-3">
                <Phone className="mt-1 h-4 w-4 shrink-0 text-[#aa8b55]" />
                <div>
                  <p className="vp-label text-[#656058]">Telephone</p>
                  <a href={telHref} className="mt-1 block text-[15px] text-[#1d3029] underline decoration-[#e9dfd0] underline-offset-4 hover:decoration-[#aa8b55]">
                    {contact.phone}
                  </a>
                </div>
              </div>
            )}
            {contact.email && (
              <div className="flex items-start gap-3">
                <Mail className="mt-1 h-4 w-4 shrink-0 text-[#aa8b55]" />
                <div>
                  <p className="vp-label text-[#656058]">Email</p>
                  <a href={`mailto:${contact.email}`} className="mt-1 block text-[15px] text-[#1d3029] underline decoration-[#e9dfd0] underline-offset-4 hover:decoration-[#aa8b55]">
                    {contact.email}
                  </a>
                </div>
              </div>
            )}

            {waHref && (
              <div className="pt-3">
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-11 items-center gap-2 border border-[#1d3029] px-5 text-[12px] font-semibold uppercase tracking-[0.09em] text-[#1d3029] hover:bg-[#1d3029] hover:text-[#f8f5ef]"
                >
                  <MessageCircle className="h-4 w-4" />
                  Chat on WhatsApp (External)
                </a>
                <p className="mt-2 text-[12px] text-[#656058]">
                  Opens WhatsApp manually; no automated messages are sent by the website.
                </p>
              </div>
            )}
          </div>

          <div className="border border-[#e9dfd0] bg-white p-8 sm:p-10 lg:col-span-7">
            <p className="vp-label text-[#aa8b55]">Direct Event Inquiry</p>
            <h2 className="mt-3 font-editorial text-[32px] font-normal text-[#1d3029]">
              Ready to discuss your date?
            </h2>
            <p className="mt-3 text-[14.5px] leading-relaxed text-[#656058]">
              Use our guided inquiry form to share your event type, preferred BS/AD date, hall preference, and estimated guest count. Submissions enter our internal event desk directly.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                href={`${base}/inquire`}
                className="inline-flex h-12 items-center bg-[#1d3029] px-7 text-[12.5px] font-semibold uppercase tracking-[0.1em] text-[#f8f5ef] hover:bg-[#284239]"
              >
                Open Inquiry Form
              </Link>
              <Link
                href={`${base}/availability`}
                className="inline-flex h-12 items-center border border-[#1d3029] px-7 text-[12.5px] font-semibold uppercase tracking-[0.1em] text-[#1d3029] hover:bg-[#1d3029] hover:text-[#f8f5ef]"
              >
                Check Availability First
              </Link>
            </div>
            {venue.config.isDemoShowcase && (
              <p className="mt-6 border-t border-[#e9dfd0] pt-4 text-[12px] text-[#656058]">
                {venue.config.demoNotice} No real contact phone numbers or map coordinates are listed.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
