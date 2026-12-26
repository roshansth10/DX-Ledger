'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, CheckCircle2 } from 'lucide-react';
import { formatNpr } from '@/lib/money';
import type {
  PublicAddonDto,
  PublicHallDto,
  PublicPackageDto,
} from '@/modules/venue/public-projections';

const STEPS = ['Event Details', 'Package & Preferences', 'Your Information', 'Review & Submit'];

export function InquiryFormClient({
  tenantSlug,
  halls,
  packages,
  addons,
}: {
  tenantSlug: string;
  halls: PublicHallDto[];
  packages: PublicPackageDto[];
  addons: PublicAddonDto[];
}) {
  const base = `/v/${tenantSlug}`;
  const [step, setStep] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [confirmation, setConfirmation] = React.useState<{
    publicReference: string;
    message: string;
  } | null>(null);

  const [idemKey] = React.useState(() =>
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `inq-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );

  const [form, setForm] = React.useState({
    eventType: 'WEDDING',
    preferredDateAd: '',
    preferredShift: 'EVENING',
    estimatedGuests: '300',
    interestedHallId: '',
    selectedPackageId: '',
    selectedPackageVersionId: '',
    selectedAddonIds: [] as string[],
    budgetNote: '',
    notes: '',
    contactName: '',
    phone: '',
    email: '',
    preferredContactMethod: 'PHONE',
    privacyAccepted: false,
    websiteHoneypot: '',
  });

  // Load non-PII prefill from Availability / Estimator via sessionStorage (never URL params!)
  React.useEffect(() => {
    try {
      const raw = sessionStorage.getItem(`dx_pub_prefill_${tenantSlug}`);
      if (!raw) return;
      const p = JSON.parse(raw) as Record<string, unknown>;
      setForm((f) => ({
        ...f,
        eventType: typeof p.eventType === 'string' ? p.eventType : f.eventType,
        preferredDateAd: typeof p.preferredDateAd === 'string' ? p.preferredDateAd : f.preferredDateAd,
        preferredShift: typeof p.preferredShift === 'string' ? p.preferredShift : f.preferredShift,
        estimatedGuests: p.estimatedGuests ? String(p.estimatedGuests) : f.estimatedGuests,
        interestedHallId: typeof p.interestedHallId === 'string' ? p.interestedHallId : f.interestedHallId,
        selectedPackageId: typeof p.selectedPackageId === 'string' ? p.selectedPackageId : f.selectedPackageId,
        selectedPackageVersionId:
          typeof p.selectedPackageVersionId === 'string'
            ? p.selectedPackageVersionId
            : f.selectedPackageVersionId,
        selectedAddonIds: Array.isArray(p.selectedAddons)
          ? p.selectedAddons.map((a) => String((a as { id: string }).id))
          : f.selectedAddonIds,
      }));
    } catch {
      // ignore storage errors
    }
  }, [tenantSlug]);

  function toggleAddon(id: string) {
    setForm((f) => ({
      ...f,
      selectedAddonIds: f.selectedAddonIds.includes(id)
        ? f.selectedAddonIds.filter((x) => x !== id)
        : [...f.selectedAddonIds, id],
    }));
  }

  async function handleSubmit() {
    setError(null);
    if (!form.privacyAccepted) {
      setError('Please acknowledge the privacy notice to submit your inquiry.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/public/v/${tenantSlug}/inquiries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contactName: form.contactName,
          phone: form.phone,
          email: form.email || null,
          preferredContactMethod: form.preferredContactMethod,
          eventType: form.eventType,
          preferredDateAd: form.preferredDateAd || null,
          preferredShift: form.preferredShift,
          interestedHallId: form.interestedHallId || null,
          estimatedGuests: Number(form.estimatedGuests) || null,
          budgetNote: form.budgetNote || null,
          selectedPackageId: form.selectedPackageId || null,
          selectedPackageVersionId: form.selectedPackageVersionId || null,
          selectedAddons: form.selectedAddonIds.map((id) => ({ id, quantity: 1 })),
          notes: form.notes || null,
          privacyAccepted: true,
          idempotencyKey: idemKey,
          websiteHoneypot: form.websiteHoneypot,
        }),
      });
      const json = (await res.json()) as {
        publicReference?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(json.error ?? 'Could not submit inquiry. Please verify your details.');
        return;
      }
      try {
        sessionStorage.removeItem(`dx_pub_prefill_${tenantSlug}`);
      } catch {
        // ignore
      }
      setConfirmation({
        publicReference: json.publicReference ?? 'INQ-RECEIVED',
        message: json.message ?? 'Your inquiry has been submitted.',
      });
    } catch {
      setError('Network error while submitting your inquiry.');
    } finally {
      setBusy(false);
    }
  }

  if (confirmation) {
    return (
      <div className="border border-[#e9dfd0] bg-white p-10 text-center sm:p-14">
        <CheckCircle2 className="mx-auto h-10 w-10 text-[#1d3029]" />
        <p className="vp-label mt-5 text-[#aa8b55]">Inquiry Received</p>
        <h2 className="mt-3 font-editorial text-[36px] font-normal text-[#1d3029]">
          Thank you for reaching out
        </h2>
        <p className="mx-auto mt-4 max-w-md text-[15px] leading-relaxed text-[#656058]">
          {confirmation.message}
        </p>
        <div className="mx-auto mt-7 inline-block border border-[#e9dfd0] bg-[#f8f5ef] px-6 py-3">
          <span className="vp-label block text-[#656058]">Reference Number</span>
          <span className="vp-tabular mt-1 block text-[18px] font-semibold tracking-wider text-[#1d3029]">
            {confirmation.publicReference}
          </span>
        </div>
        <p className="mt-5 text-[12.5px] text-[#656058]">
          Note: Submitting an inquiry does not reserve a hall or create an invoice. Our team will confirm availability directly.
        </p>
        <div className="mt-8">
          <Link
            href={base}
            className="inline-flex h-11 items-center border border-[#1d3029] px-6 text-[12px] font-semibold uppercase tracking-[0.09em] text-[#1d3029] hover:bg-[#1d3029] hover:text-[#f8f5ef]"
          >
            Return to Homepage
          </Link>
        </div>
      </div>
    );
  }

  const chosenHall = halls.find((h) => h.id === form.interestedHallId);
  const chosenPkg = packages.find((p) => p.id === form.selectedPackageId);

  return (
    <div className="border border-[#e9dfd0] bg-white p-6 sm:p-10">
      {/* Progress indicator */}
      <ol className="mb-9 grid grid-cols-2 gap-3 border-b border-[#e9dfd0] pb-6 sm:grid-cols-4">
        {STEPS.map((label, i) => (
          <li key={label} className={i === step ? 'text-[#1d3029]' : 'text-[#656058]/70'}>
            <span className={`vp-tabular block text-[11px] font-semibold tracking-[0.14em] ${i <= step ? 'text-[#aa8b55]' : ''}`}>
              0{i + 1}
            </span>
            <span className={`mt-1 block text-[13px] ${i === step ? 'font-semibold' : ''}`}>{label}</span>
          </li>
        ))}
      </ol>

      {/* Honeypot field hidden from human users */}
      <div className="hidden" aria-hidden="true">
        <label htmlFor="hp-website">Website</label>
        <input
          id="hp-website"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={form.websiteHoneypot}
          onChange={(e) => setForm((f) => ({ ...f, websiteHoneypot: e.target.value }))}
        />
      </div>

      {step === 0 && (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="inq-type" className="vp-label block text-[#656058]">Event Type *</label>
            <select
              id="inq-type"
              value={form.eventType}
              onChange={(e) => setForm((f) => ({ ...f, eventType: e.target.value }))}
              className="mt-2 h-11 w-full border border-[#e9dfd0] bg-[#f8f5ef]/40 px-3 text-[14px]"
            >
              {['WEDDING', 'RECEPTION', 'ENGAGEMENT', 'BRATABANDHA', 'CORPORATE', 'ANNIVERSARY', 'BIRTHDAY', 'OTHER'].map((t) => (
                <option key={t} value={t}>{t.charAt(0) + t.slice(1).toLowerCase()}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="inq-guests" className="vp-label block text-[#656058]">Estimated Guests *</label>
            <input
              id="inq-guests"
              type="number"
              min={1}
              max={5000}
              value={form.estimatedGuests}
              onChange={(e) => setForm((f) => ({ ...f, estimatedGuests: e.target.value }))}
              className="vp-tabular mt-2 h-11 w-full border border-[#e9dfd0] bg-[#f8f5ef]/40 px-3 text-[14px]"
            />
          </div>
          <div>
            <label htmlFor="inq-date" className="vp-label block text-[#656058]">Preferred Date (AD)</label>
            <input
              id="inq-date"
              type="date"
              value={form.preferredDateAd}
              onChange={(e) => setForm((f) => ({ ...f, preferredDateAd: e.target.value }))}
              className="vp-tabular mt-2 h-11 w-full border border-[#e9dfd0] bg-[#f8f5ef]/40 px-3 text-[14px]"
            />
          </div>
          <div>
            <label htmlFor="inq-shift" className="vp-label block text-[#656058]">Preferred Shift</label>
            <select
              id="inq-shift"
              value={form.preferredShift}
              onChange={(e) => setForm((f) => ({ ...f, preferredShift: e.target.value }))}
              className="mt-2 h-11 w-full border border-[#e9dfd0] bg-[#f8f5ef]/40 px-3 text-[14px]"
            >
              <option value="MORNING">Morning</option>
              <option value="DAY">Day</option>
              <option value="EVENING">Evening</option>
              <option value="FULL_DAY">Full Day</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="inq-hall" className="vp-label block text-[#656058]">Preferred Hall</label>
            <select
              id="inq-hall"
              value={form.interestedHallId}
              onChange={(e) => setForm((f) => ({ ...f, interestedHallId: e.target.value }))}
              className="mt-2 h-11 w-full border border-[#e9dfd0] bg-[#f8f5ef]/40 px-3 text-[14px]"
            >
              <option value="">Open to recommendations</option>
              {halls.map((h) => (
                <option key={h.id} value={h.id}>{h.name} ({h.minCapacity}–{h.maxCapacity} guests)</option>
              ))}
            </select>
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="space-y-6">
          <div>
            <label htmlFor="inq-pkg" className="vp-label block text-[#656058]">Interested Package</label>
            <select
              id="inq-pkg"
              value={form.selectedPackageId}
              onChange={(e) => {
                const p = packages.find((x) => x.id === e.target.value);
                setForm((f) => ({
                  ...f,
                  selectedPackageId: e.target.value,
                  selectedPackageVersionId: p?.versionId ?? '',
                }));
              }}
              className="mt-2 h-11 w-full border border-[#e9dfd0] bg-[#f8f5ef]/40 px-3 text-[14px]"
            >
              <option value="">Undecided / Custom</option>
              {packages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — NPR {formatNpr(BigInt(p.perPlatePricePaisa))}/plate (min {p.minGuests})
                </option>
              ))}
            </select>
          </div>

          {addons.length > 0 && (
            <div>
              <p className="vp-label text-[#656058]">Optional Add-ons</p>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {addons.map((a) => (
                  <label
                    key={a.id}
                    className="flex cursor-pointer items-center gap-2.5 border border-[#e9dfd0] px-3 py-2.5 text-[13.5px]"
                  >
                    <input
                      type="checkbox"
                      checked={form.selectedAddonIds.includes(a.id)}
                      onChange={() => toggleAddon(a.id)}
                      className="h-4 w-4 accent-[#1d3029]"
                    />
                    <span>{a.name}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div>
            <label htmlFor="inq-budget" className="vp-label block text-[#656058]">Estimated Budget (Optional)</label>
            <input
              id="inq-budget"
              type="text"
              value={form.budgetNote}
              onChange={(e) => setForm((f) => ({ ...f, budgetNote: e.target.value }))}
              placeholder="e.g., NPR 5–7 Lakhs"
              className="mt-2 h-11 w-full border border-[#e9dfd0] bg-[#f8f5ef]/40 px-3 text-[14px]"
            />
          </div>

          <div>
            <label htmlFor="inq-notes" className="vp-label block text-[#656058]">Special Requirements</label>
            <textarea
              id="inq-notes"
              rows={4}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Menu preferences, seating style, ceremonies, or questions..."
              className="mt-2 w-full border border-[#e9dfd0] bg-[#f8f5ef]/40 p-3 text-[14px]"
            />
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor="inq-name" className="vp-label block text-[#656058]">Full Name *</label>
              <input
                id="inq-name"
                type="text"
                required
                value={form.contactName}
                onChange={(e) => setForm((f) => ({ ...f, contactName: e.target.value }))}
                className="mt-2 h-11 w-full border border-[#e9dfd0] bg-[#f8f5ef]/40 px-3 text-[14px]"
              />
            </div>
            <div>
              <label htmlFor="inq-phone" className="vp-label block text-[#656058]">Phone Number *</label>
              <input
                id="inq-phone"
                type="tel"
                required
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                placeholder="98XXXXXXXX"
                className="vp-tabular mt-2 h-11 w-full border border-[#e9dfd0] bg-[#f8f5ef]/40 px-3 text-[14px]"
              />
            </div>
            <div>
              <label htmlFor="inq-email" className="vp-label block text-[#656058]">Email (Optional)</label>
              <input
                id="inq-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                className="mt-2 h-11 w-full border border-[#e9dfd0] bg-[#f8f5ef]/40 px-3 text-[14px]"
              />
            </div>
            <div>
              <label htmlFor="inq-contact-method" className="vp-label block text-[#656058]">Preferred Contact</label>
              <select
                id="inq-contact-method"
                value={form.preferredContactMethod}
                onChange={(e) => setForm((f) => ({ ...f, preferredContactMethod: e.target.value }))}
                className="mt-2 h-11 w-full border border-[#e9dfd0] bg-[#f8f5ef]/40 px-3 text-[14px]"
              >
                <option value="PHONE">Phone Call</option>
                <option value="WHATSAPP">WhatsApp</option>
                <option value="EMAIL">Email</option>
              </select>
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-3 border border-[#e9dfd0] bg-[#f8f5ef]/60 p-4 text-[13.5px] leading-relaxed text-[#292724]">
            <input
              type="checkbox"
              checked={form.privacyAccepted}
              onChange={(e) => setForm((f) => ({ ...f, privacyAccepted: e.target.checked }))}
              className="mt-1 h-4 w-4 accent-[#1d3029]"
            />
            <span>
              I acknowledge the{' '}
              <Link href={`${base}/privacy`} target="_blank" className="underline decoration-[#aa8b55] underline-offset-4">
                Privacy Policy
              </Link>{' '}
              and consent to the venue team contacting me regarding this inquiry.
            </span>
          </label>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4 text-[14.5px]">
          <p className="text-[13.5px] text-[#656058]">
            Please review your inquiry before submitting. This sends an inquiry directly to our events desk — it does not confirm a reservation.
          </p>
          <dl className="divide-y divide-[#e9dfd0] border-y border-[#e9dfd0]">
            <div className="flex justify-between py-3"><dt className="text-[#656058]">Event</dt><dd className="font-medium text-[#1d3029]">{form.eventType} · {form.estimatedGuests} guests</dd></div>
            <div className="flex justify-between py-3"><dt className="text-[#656058]">Preferred Date / Shift</dt><dd className="vp-tabular font-medium text-[#1d3029]">{form.preferredDateAd || 'Flexible'} · {form.preferredShift}</dd></div>
            <div className="flex justify-between py-3"><dt className="text-[#656058]">Hall Preference</dt><dd className="font-medium text-[#1d3029]">{chosenHall?.name || 'Open to recommendations'}</dd></div>
            <div className="flex justify-between py-3"><dt className="text-[#656058]">Package</dt><dd className="font-medium text-[#1d3029]">{chosenPkg?.name || 'Undecided / Custom'}</dd></div>
            <div className="flex justify-between py-3"><dt className="text-[#656058]">Contact</dt><dd className="font-medium text-[#1d3029]">{form.contactName || '—'} · {form.phone || '—'}</dd></div>
          </dl>
        </div>
      )}

      {error && (
        <p className="mt-5 border border-[#991b1b]/30 bg-[#fef2f2] px-4 py-2.5 text-[13.5px] text-[#991b1b]">
          {error}
        </p>
      )}

      <div className="mt-9 flex flex-wrap items-center justify-between gap-3 border-t border-[#e9dfd0] pt-6">
        <button
          type="button"
          onClick={() => { setError(null); setStep((s) => Math.max(0, s - 1)); }}
          disabled={step === 0}
          className="inline-flex h-11 items-center gap-1.5 border border-[#e9dfd0] px-5 text-[12px] font-semibold uppercase tracking-[0.08em] text-[#292724] disabled:opacity-40 cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back
        </button>

        {step < 3 ? (
          <button
            type="button"
            onClick={() => {
              setError(null);
              if (step === 2 && (form.contactName.trim().length < 2 || form.phone.trim().length < 7)) {
                setError('Please enter your full name and a valid phone number.');
                return;
              }
              if (step === 2 && !form.privacyAccepted) {
                setError('Please acknowledge the privacy notice to continue.');
                return;
              }
              setStep((s) => Math.min(3, s + 1));
            }}
            className="inline-flex h-11 items-center gap-2 bg-[#1d3029] px-7 text-[12px] font-semibold uppercase tracking-[0.09em] text-[#f8f5ef] hover:bg-[#284239] cursor-pointer"
          >
            Continue <ArrowRight className="h-3.5 w-3.5" />
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={handleSubmit}
            className="inline-flex h-11 items-center gap-2 bg-[#1d3029] px-8 text-[12px] font-semibold uppercase tracking-[0.09em] text-[#f8f5ef] hover:bg-[#284239] disabled:opacity-60 cursor-pointer"
          >
            {busy ? 'Submitting...' : 'Submit Inquiry'}
          </button>
        )}
      </div>
    </div>
  );
}
