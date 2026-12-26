'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { formatNpr } from '@/lib/money';
import type {
  PublicAddonDto,
  PublicEstimateResult,
  PublicHallDto,
  PublicPackageDto,
} from '@/modules/venue/public-projections';

const EVENT_TYPES = [
  'WEDDING',
  'RECEPTION',
  'ENGAGEMENT',
  'BRATABANDHA',
  'CORPORATE',
  'ANNIVERSARY',
  'BIRTHDAY',
];

export function EstimatorClient({
  tenantSlug,
  halls,
  packages,
  addons,
  initialHallId,
  initialPackageId,
  initialGuests,
}: {
  tenantSlug: string;
  halls: PublicHallDto[];
  packages: PublicPackageDto[];
  addons: PublicAddonDto[];
  initialHallId: string;
  initialPackageId: string;
  initialGuests: number;
}) {
  const router = useRouter();
  const [eventType, setEventType] = React.useState('WEDDING');
  const [guestCount, setGuestCount] = React.useState(initialGuests || 350);
  const [hallId, setHallId] = React.useState(initialHallId || halls[0]?.id || '');
  const [packageId, setPackageId] = React.useState(initialPackageId || packages[1]?.id || packages[0]?.id || '');
  const [selectedAddons, setSelectedAddons] = React.useState<Set<string>>(new Set());
  const [estimate, setEstimate] = React.useState<PublicEstimateResult | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!packageId) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setBusy(true);
      setError(null);
      try {
        const res = await fetch(`/api/public/v/${tenantSlug}/estimate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eventType,
            guestCount: Math.max(1, Math.min(5000, guestCount)),
            hallId: hallId || null,
            packageId,
            addons: Array.from(selectedAddons).map((id) => ({ id, quantity: 1 })),
          }),
        });
        const json = (await res.json()) as PublicEstimateResult & { error?: string };
        if (cancelled) return;
        if (!res.ok) {
          setError(json.error ?? 'Could not compute estimate.');
          setEstimate(null);
        } else {
          setEstimate(json);
        }
      } catch {
        if (!cancelled) setError('Network error while updating estimate.');
      } finally {
        if (!cancelled) setBusy(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [tenantSlug, eventType, guestCount, hallId, packageId, selectedAddons]);

  function toggleAddon(id: string) {
    setSelectedAddons((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleRequestQuotation() {
    if (!estimate) return;
    try {
      sessionStorage.setItem(
        `dx_pub_prefill_${tenantSlug}`,
        JSON.stringify({
          eventType,
          estimatedGuests: guestCount,
          interestedHallId: hallId || null,
          selectedPackageId: estimate.package.id,
          selectedPackageVersionId: estimate.package.versionId,
          selectedAddons: Array.from(selectedAddons).map((id) => ({ id, quantity: 1 })),
        }),
      );
    } catch {
      // ignore storage errors
    }
    router.push(`/v/${tenantSlug}/inquire`);
  }

  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
      {/* Left: Controls */}
      <div className="space-y-9 lg:col-span-7">
        {/* Event Type & Hall */}
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="est-event-type" className="vp-label block text-[#656058]">
              Event Type
            </label>
            <select
              id="est-event-type"
              value={eventType}
              onChange={(e) => setEventType(e.target.value)}
              className="mt-2 h-11 w-full border border-[#e9dfd0] bg-white px-3 text-[14px] text-[#292724]"
            >
              {EVENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t.charAt(0) + t.slice(1).toLowerCase()}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="est-hall" className="vp-label block text-[#656058]">
              Preferred Hall
            </label>
            <select
              id="est-hall"
              value={hallId}
              onChange={(e) => setHallId(e.target.value)}
              className="mt-2 h-11 w-full border border-[#e9dfd0] bg-white px-3 text-[14px] text-[#292724]"
            >
              <option value="">Undecided</option>
              {halls.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name} ({h.minCapacity}–{h.maxCapacity})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Guest Slider */}
        <div className="border-t border-[#e9dfd0] pt-7">
          <div className="flex items-baseline justify-between gap-4">
            <label htmlFor="est-guests" className="vp-label text-[#656058]">
              Number of Guests
            </label>
            <input
              id="est-guests-num"
              type="number"
              min={50}
              max={1500}
              value={guestCount}
              onChange={(e) => setGuestCount(Math.max(1, Math.min(5000, Number(e.target.value) || 1)))}
              aria-label="Guest count number input"
              className="vp-tabular h-10 w-24 border border-[#e9dfd0] bg-white px-3 text-right text-[15px] font-semibold text-[#1d3029]"
            />
          </div>
          <input
            id="est-guests"
            type="range"
            min={50}
            max={800}
            step={10}
            value={Math.min(800, Math.max(50, guestCount))}
            onChange={(e) => setGuestCount(Number(e.target.value))}
            className="vp-slider mt-5 w-full"
          />
          <div className="vp-tabular mt-2 flex justify-between text-[12px] text-[#656058]">
            <span>50</span>
            <span>300</span>
            <span>550</span>
            <span>800+</span>
          </div>
        </div>

        {/* Package Selection */}
        <div className="border-t border-[#e9dfd0] pt-7">
          <p className="vp-label text-[#656058]">Select Menu Package</p>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {packages.map((pkg) => {
              const active = pkg.id === packageId;
              return (
                <button
                  key={pkg.id}
                  type="button"
                  onClick={() => setPackageId(pkg.id)}
                  className={`flex flex-col border p-4 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-[#1d3029] bg-[#1d3029] text-[#f8f5ef]'
                      : 'border-[#e9dfd0] bg-white text-[#292724] hover:border-[#1d3029]'
                  }`}
                >
                  <span className={`text-[11px] font-semibold uppercase tracking-[0.12em] ${active ? 'text-[#aa8b55]' : 'text-[#aa8b55]'}`}>
                    {pkg.tier}
                  </span>
                  <span className="mt-1 font-editorial text-[24px] leading-tight">{pkg.name}</span>
                  <span className={`vp-tabular mt-2 text-[13.5px] font-medium ${active ? 'text-[#e9dfd0]' : 'text-[#656058]'}`}>
                    NPR {formatNpr(BigInt(pkg.perPlatePricePaisa))} / plate
                  </span>
                  <span className={`mt-1 text-[11.5px] ${active ? 'text-[#e9dfd0]/70' : 'text-[#656058]'}`}>
                    Min {pkg.minGuests} guests
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Optional Add-ons */}
        {addons.length > 0 && (
          <div className="border-t border-[#e9dfd0] pt-7">
            <p className="vp-label text-[#656058]">Optional Enhancements</p>
            <div className="mt-4 divide-y divide-[#e9dfd0] border-y border-[#e9dfd0] bg-white">
              {addons.map((a) => {
                const checked = selectedAddons.has(a.id);
                return (
                  <label
                    key={a.id}
                    className="flex cursor-pointer items-center justify-between gap-4 px-4 py-3.5 hover:bg-[#f8f5ef]/60"
                  >
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleAddon(a.id)}
                        className="mt-1 h-4 w-4 accent-[#1d3029]"
                      />
                      <div>
                        <p className="text-[14px] font-medium text-[#1d3029]">{a.name}</p>
                        {a.description && (
                          <p className="text-[12.5px] text-[#656058]">{a.description}</p>
                        )}
                      </div>
                    </div>
                    <span className="vp-tabular shrink-0 text-[13.5px] font-medium text-[#292724]">
                      NPR {formatNpr(BigInt(a.pricePaisa))}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Right: Sticky Authoritative Server Estimate */}
      <aside className="lg:col-span-5">
        <div className="sticky top-28 border border-[#e9dfd0] bg-white p-7 sm:p-8">
          <div className="flex items-baseline justify-between">
            <p className="vp-label text-[#aa8b55]">Estimated Event Cost</p>
            {busy && <span className="text-[11.5px] text-[#656058]">Updating...</span>}
          </div>

          {error && (
            <p className="mt-4 border border-[#991b1b]/30 bg-[#fef2f2] px-3 py-2 text-[13px] text-[#991b1b]">
              {error}
            </p>
          )}

          {estimate && (
            <div className="mt-6 space-y-4 text-[14px]">
              <div className="flex justify-between gap-4">
                <span className="text-[#656058]">
                  {estimate.package.name} ({estimate.billableGuests} plates × NPR{' '}
                  {formatNpr(BigInt(estimate.package.perPlatePricePaisa))})
                </span>
                <span className="vp-tabular shrink-0 font-medium text-[#1d3029]">
                  {formatNpr(BigInt(estimate.foodSubtotalPaisa))}
                </span>
              </div>

              {estimate.minGuestsEnforced && (
                <p className="border-l-2 border-[#aa8b55] bg-[#f8f5ef] px-3 py-2 text-[12px] text-[#656058]">
                  Minimum package requirement of {estimate.package.minGuests} guests applied to this estimate.
                </p>
              )}

              {estimate.addons.length > 0 && (
                <div className="flex justify-between gap-4">
                  <span className="text-[#656058]">
                    Additional services ({estimate.addons.length})
                  </span>
                  <span className="vp-tabular shrink-0 font-medium text-[#1d3029]">
                    {formatNpr(BigInt(estimate.addonsSubtotalPaisa))}
                  </span>
                </div>
              )}

              {BigInt(estimate.hallRentalPaisa) > 0n && (
                <div className="flex justify-between gap-4">
                  <span className="text-[#656058]">Base hall rental</span>
                  <span className="vp-tabular shrink-0 font-medium text-[#1d3029]">
                    {formatNpr(BigInt(estimate.hallRentalPaisa))}
                  </span>
                </div>
              )}

              <div className="flex justify-between gap-4 border-t border-[#e9dfd0] pt-3">
                <span className="text-[#656058]">Subtotal (excl. tax)</span>
                <span className="vp-tabular font-medium text-[#1d3029]">
                  NPR {formatNpr(BigInt(estimate.subtotalExclTaxPaisa))}
                </span>
              </div>

              {estimate.showEstimatedVat && (
                <div className="flex justify-between gap-4">
                  <span className="text-[#656058]">
                    Estimated VAT ({(estimate.vatRateBps / 100).toFixed(0)}%)
                  </span>
                  <span className="vp-tabular font-medium text-[#1d3029]">
                    NPR {formatNpr(BigInt(estimate.estimatedVatPaisa))}
                  </span>
                </div>
              )}

              <div className="border-t border-[#1d3029] pt-4">
                <div className="flex items-baseline justify-between gap-4">
                  <span className="font-editorial text-[24px] text-[#1d3029]">Estimated Total</span>
                  <span className="vp-tabular text-[26px] font-semibold text-[#1d3029]">
                    NPR {formatNpr(BigInt(estimate.estimatedTotalPaisa))}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleRequestQuotation}
                className="mt-4 inline-flex h-12 w-full items-center justify-center gap-2 bg-[#1d3029] px-6 text-[12.5px] font-semibold uppercase tracking-[0.1em] text-[#f8f5ef] hover:bg-[#284239] cursor-pointer"
              >
                Request Official Quotation
                <ArrowRight className="h-4 w-4" />
              </button>

              <p className="text-[12px] leading-relaxed text-[#656058]">
                {estimate.taxDisclosureNote} {estimate.disclaimer}
              </p>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
