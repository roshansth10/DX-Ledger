'use client';

import * as React from 'react';
import Link from 'next/link';
import { Calendar, CheckCircle2, Users, XCircle } from 'lucide-react';
import { adToBs, bsToAd, formatAdIso, formatBsIso } from '@/lib/nepali-date';
import type { PublicHallDto } from '@/modules/venue/public-projections';

interface AvailabilityResponse {
  dateAd: string;
  dateBs: string;
  shift: string;
  guestCount: number;
  halls: Array<{
    id: string;
    slug: string;
    name: string;
    minCapacity: number;
    maxCapacity: number;
    seatingCapacity: number | null;
    parkingCapacity: number | null;
    status: 'AVAILABLE' | 'UNAVAILABLE';
    capacityFit: boolean;
    isPreferred: boolean;
  }>;
  preferredUnavailable: boolean;
  alternativeHalls: Array<{ id: string; slug: string; name: string; maxCapacity: number }>;
  disclaimer: string;
}

export function AvailabilityClient({
  tenantSlug,
  halls,
  todayAd,
  initialDate,
  initialShift,
  initialGuests,
  initialHallId,
}: {
  tenantSlug: string;
  halls: PublicHallDto[];
  todayAd: string;
  initialDate: string;
  initialShift: string;
  initialGuests: number;
  initialHallId: string;
}) {
  const base = `/v/${tenantSlug}`;
  const [calMode, setCalMode] = React.useState<'BS' | 'AD'>('BS');
  const [dateAd, setDateAd] = React.useState(initialDate || todayAd);
  const [bsInput, setBsInput] = React.useState(() => {
    try {
      return formatBsIso(adToBs(initialDate || todayAd));
    } catch {
      return '';
    }
  });
  const [shift, setShift] = React.useState(initialShift || 'EVENING');
  const [guestCount, setGuestCount] = React.useState(String(initialGuests || 300));
  const [preferredHallId, setPreferredHallId] = React.useState(initialHallId || '');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<AvailabilityResponse | null>(null);

  function syncAdDate(nextAd: string) {
    setDateAd(nextAd);
    try {
      setBsInput(formatBsIso(adToBs(nextAd)));
    } catch {
      setBsInput('');
    }
  }

  function handleBsChange(val: string) {
    setBsInput(val);
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val.trim());
    if (!m) return;
    try {
      const ad = bsToAd(Number(m[1]), Number(m[2]), Number(m[3]));
      setDateAd(formatAdIso(ad));
      setError(null);
    } catch {
      setError('Please enter a valid Bikram Sambat date (YYYY-MM-DD).');
    }
  }

  async function runCheck(e?: React.FormEvent) {
    e?.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/public/v/${tenantSlug}/availability`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dateAd,
          shift,
          guestCount: Math.max(0, Number(guestCount) || 0),
          preferredHallId: preferredHallId || null,
        }),
      });
      const json = (await res.json()) as AvailabilityResponse & { error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Unable to check availability.');
        setResult(null);
        return;
      }
      setResult(json);
    } catch {
      setError('Network error while checking availability.');
    } finally {
      setBusy(false);
    }
  }

  function stashPrefill(hallId: string) {
    try {
      sessionStorage.setItem(
        `dx_pub_prefill_${tenantSlug}`,
        JSON.stringify({
          preferredDateAd: dateAd,
          preferredShift: shift,
          estimatedGuests: Number(guestCount) || 300,
          interestedHallId: hallId,
        }),
      );
    } catch {
      // ignore storage errors
    }
  }

  return (
    <div className="space-y-10">
      <form
        onSubmit={runCheck}
        className="border border-[#e9dfd0] bg-white p-6 sm:p-8"
      >
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <p className="vp-label text-[#aa8b55]">Check Date &amp; Shift</p>
          <div className="inline-flex border border-[#e9dfd0]" role="group" aria-label="Calendar mode">
            {(['BS', 'AD'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setCalMode(mode)}
                className={`h-9 px-4 text-[12px] font-semibold tracking-[0.06em] cursor-pointer ${
                  calMode === mode
                    ? 'bg-[#1d3029] text-[#f8f5ef]'
                    : 'bg-white text-[#292724] hover:bg-[#f8f5ef]'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="av-date" className="vp-label block text-[#656058]">
              {calMode === 'BS' ? 'Event Date (BS)' : 'Event Date (AD)'}
            </label>
            {calMode === 'BS' ? (
              <input
                id="av-date"
                type="text"
                value={bsInput}
                onChange={(e) => handleBsChange(e.target.value)}
                placeholder="YYYY-MM-DD"
                className="vp-tabular mt-2 h-11 w-full border border-[#e9dfd0] bg-[#f8f5ef]/50 px-3 text-[14px] text-[#292724]"
                required
              />
            ) : (
              <input
                id="av-date"
                type="date"
                value={dateAd}
                min={todayAd}
                onChange={(e) => syncAdDate(e.target.value)}
                className="vp-tabular mt-2 h-11 w-full border border-[#e9dfd0] bg-[#f8f5ef]/50 px-3 text-[14px] text-[#292724]"
                required
              />
            )}
            <p className="vp-tabular mt-1.5 text-[11.5px] text-[#656058]">
              {calMode === 'BS' ? `AD: ${dateAd}` : `BS: ${bsInput || '—'}`}
            </p>
          </div>

          <div>
            <label htmlFor="av-shift" className="vp-label block text-[#656058]">
              Preferred Shift
            </label>
            <select
              id="av-shift"
              value={shift}
              onChange={(e) => setShift(e.target.value)}
              className="mt-2 h-11 w-full border border-[#e9dfd0] bg-[#f8f5ef]/50 px-3 text-[14px] text-[#292724]"
            >
              <option value="MORNING">Morning</option>
              <option value="DAY">Day</option>
              <option value="EVENING">Evening</option>
              <option value="FULL_DAY">Full Day</option>
            </select>
          </div>

          <div>
            <label htmlFor="av-guests" className="vp-label block text-[#656058]">
              Guest Count
            </label>
            <input
              id="av-guests"
              type="number"
              min={1}
              max={5000}
              value={guestCount}
              onChange={(e) => setGuestCount(e.target.value)}
              className="vp-tabular mt-2 h-11 w-full border border-[#e9dfd0] bg-[#f8f5ef]/50 px-3 text-[14px] text-[#292724]"
            />
          </div>

          <div>
            <label htmlFor="av-hall" className="vp-label block text-[#656058]">
              Preferred Hall
            </label>
            <select
              id="av-hall"
              value={preferredHallId}
              onChange={(e) => setPreferredHallId(e.target.value)}
              className="mt-2 h-11 w-full border border-[#e9dfd0] bg-[#f8f5ef]/50 px-3 text-[14px] text-[#292724]"
            >
              <option value="">Any available hall</option>
              {halls.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name} ({h.minCapacity}–{h.maxCapacity})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-4">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex h-12 items-center gap-2 bg-[#1d3029] px-7 text-[12.5px] font-semibold uppercase tracking-[0.1em] text-[#f8f5ef] hover:bg-[#284239] disabled:opacity-60 cursor-pointer"
          >
            <Calendar className="h-4 w-4" />
            {busy ? 'Checking...' : 'Check Live Availability'}
          </button>
          <span className="text-[12.5px] text-[#656058]">
            Displays availability status only — never exposes customer or event details.
          </span>
        </div>

        {error && (
          <p className="mt-4 border border-[#991b1b]/30 bg-[#fef2f2] px-4 py-2.5 text-[13.5px] text-[#991b1b]">
            {error}
          </p>
        )}
      </form>

      {result && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#e9dfd0] pb-4">
            <h2 className="font-editorial text-[32px] font-normal text-[#1d3029]">
              Results for {result.dateBs} BS ({result.dateAd})
            </h2>
            <span className="vp-label text-[#aa8b55]">{result.shift.replace('_', ' ')} Shift</span>
          </div>

          {result.preferredUnavailable && result.alternativeHalls.length > 0 && (
            <div className="border border-[#aa8b55]/50 bg-[#f2ebe0] px-5 py-4 text-[14px] text-[#292724]">
              Your preferred hall is unavailable for this shift. Available alternatives for{' '}
              <span className="vp-tabular font-semibold">{result.guestCount}</span> guests:{' '}
              {result.alternativeHalls.map((h) => h.name).join(', ')}.
            </div>
          )}

          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {result.halls.map((hall) => {
              const available = hall.status === 'AVAILABLE';
              return (
                <div
                  key={hall.id}
                  className={`flex flex-col border bg-white p-6 ${
                    hall.isPreferred ? 'border-[#1d3029]' : 'border-[#e9dfd0]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-editorial text-[26px] font-normal leading-tight text-[#1d3029]">
                      {hall.name}
                    </h3>
                    {available ? (
                      <span className="inline-flex shrink-0 items-center gap-1 bg-[#e8f2ec] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#1d3029]">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Available
                      </span>
                    ) : (
                      <span className="inline-flex shrink-0 items-center gap-1 bg-[#fef2f2] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#991b1b]">
                        <XCircle className="h-3.5 w-3.5" /> Unavailable
                      </span>
                    )}
                  </div>

                  <p className="vp-tabular mt-3 inline-flex items-center gap-1.5 text-[13px] text-[#656058]">
                    <Users className="h-3.5 w-3.5 text-[#aa8b55]" />
                    {hall.minCapacity}–{hall.maxCapacity} guests
                    {!hall.capacityFit && (
                      <span className="ml-1 text-[#991b1b]">(below guest count)</span>
                    )}
                  </p>

                  <div className="mt-6 flex flex-1 flex-col justify-end gap-2.5">
                    {available && (
                      <>
                        <Link
                          href={`${base}/estimator?hall=${hall.id}&guests=${result.guestCount || 300}`}
                          onClick={() => stashPrefill(hall.id)}
                          className="inline-flex h-10 items-center justify-center bg-[#1d3029] text-[12px] font-semibold uppercase tracking-[0.08em] text-[#f8f5ef] hover:bg-[#284239]"
                        >
                          Estimate Cost
                        </Link>
                        <Link
                          href={`${base}/inquire`}
                          onClick={() => stashPrefill(hall.id)}
                          className="inline-flex h-10 items-center justify-center border border-[#1d3029] text-[12px] font-semibold uppercase tracking-[0.08em] text-[#1d3029] hover:bg-[#1d3029] hover:text-[#f8f5ef]"
                        >
                          Request This Date
                        </Link>
                      </>
                    )}
                    {!available && (
                      <Link
                        href={`${base}/inquire`}
                        onClick={() => stashPrefill(hall.id)}
                        className="inline-flex h-10 items-center justify-center border border-[#e9dfd0] text-[12px] font-medium text-[#656058] hover:border-[#1d3029] hover:text-[#1d3029]"
                      >
                        Join Waitlist / Ask Team
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <p className="text-[12.5px] leading-relaxed text-[#656058]">{result.disclaimer}</p>
        </div>
      )}
    </div>
  );
}
