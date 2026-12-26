'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, Search, X, AlertCircle, Check } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, SelectNative } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatNpr, type NumberGrouping } from '@/lib/money';
import type { BookingSummaryDto } from '@/modules/venue/bookings';

interface OptionItem {
  id: string;
  name: string;
}

interface PackageOption {
  id: string;
  name: string;
  perPlatePricePaisa: string;
  minGuests: number;
}

export function BookingsClient({
  initialBookings,
  halls,
  branches,
  customers,
  packages,
  todayAd,
  numberFormat,
  canViewFinancials,
  canManage,
  openWizardInitially,
}: {
  initialBookings: BookingSummaryDto[];
  halls: Array<OptionItem & { branchId: string; maxCapacity: number }>;
  branches: OptionItem[];
  customers: OptionItem[];
  packages: PackageOption[];
  todayAd: string;
  numberFormat: NumberGrouping;
  canViewFinancials: boolean;
  canManage: boolean;
  openWizardInitially?: boolean;
}) {
  const router = useRouter();
  const [bookings, setBookings] = React.useState(initialBookings);
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [wizardOpen, setWizardOpen] = React.useState(Boolean(openWizardInitially));
  const [step, setStep] = React.useState(1);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const [form, setForm] = React.useState({
    customerId: customers[0]?.id ?? '',
    eventTitle: '',
    eventType: 'WEDDING',
    branchId: branches[0]?.id ?? '',
    hallIds: halls[0] ? [halls[0].id] : ([] as string[]),
    eventDateAd: todayAd,
    shiftType: 'EVENING',
    startTime: '16:30',
    endTime: '22:30',
    estimatedGuests: '250',
    guaranteedGuests: '250',
    bufferGuests: '20',
    packageId: packages[0]?.id ?? '',
    status: 'TENTATIVE_HOLD',
    holdHours: '48',
    notes: '',
  });

  const fmt = (p?: string | bigint) => formatNpr(BigInt(p ?? '0'), { grouping: numberFormat });

  const selectedPkg = packages.find((p) => p.id === form.packageId) ?? null;
  const estBillable = Math.max(Number(form.guaranteedGuests || 0), selectedPkg?.minGuests ?? 0);
  const estFoodTotal = selectedPkg ? BigInt(estBillable) * BigInt(selectedPkg.perPlatePricePaisa) : 0n;

  const filtered = bookings.filter((b) => {
    if (statusFilter && b.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        b.bookingCode.toLowerCase().includes(q) ||
        b.eventTitle.toLowerCase().includes(q) ||
        (b.customerName ?? '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  async function refresh() {
    const res = await fetch('/api/venue/bookings');
    if (res.ok) {
      const json = (await res.json()) as { bookings: BookingSummaryDto[] };
      setBookings(json.bookings);
    }
  }

  async function handleSubmit() {
    setError(null);
    setBusy(true);
    try {
      const estTotalNpr = (estFoodTotal / 100n).toString();
      const milestones =
        form.status !== 'MAINTENANCE_BLOCK' && estFoodTotal > 0n
          ? [
              { title: 'Booking Advance (25%)', milestoneType: 'PERCENT', percentBps: 2500, amount: ((estFoodTotal * 25n) / 10000n).toString() },
              { title: 'Pre-Event Installment (50%)', milestoneType: 'PERCENT', percentBps: 5000, amount: ((estFoodTotal * 50n) / 10000n).toString() },
              { title: 'Final Settlement (25%)', milestoneType: 'PERCENT', percentBps: 2500, amount: ((estFoodTotal * 25n) / 10000n).toString() },
            ]
          : [];

      const res = await fetch('/api/venue/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branchId: form.branchId,
          hallIds: form.hallIds,
          customerId: form.status === 'MAINTENANCE_BLOCK' ? null : form.customerId || null,
          eventTitle: form.eventTitle,
          eventType: form.status === 'MAINTENANCE_BLOCK' ? 'MAINTENANCE' : form.eventType,
          eventDateAd: form.eventDateAd,
          shiftType: form.shiftType,
          startTime: form.shiftType === 'CUSTOM' ? form.startTime : undefined,
          endTime: form.shiftType === 'CUSTOM' ? form.endTime : undefined,
          status: form.status,
          holdHours: Number(form.holdHours || 48),
          estimatedGuests: Number(form.estimatedGuests || 0),
          guaranteedGuests: Number(form.guaranteedGuests || 0),
          bufferGuests: Number(form.bufferGuests || 0),
          estimatedTotal: estTotalNpr,
          packageSnapshot: selectedPkg
            ? {
                packageId: selectedPkg.id,
                name: selectedPkg.name,
                perPlatePricePaisa: selectedPkg.perPlatePricePaisa,
                minGuests: selectedPkg.minGuests,
              }
            : null,
          customerNotes: form.notes || null,
          milestones,
        }),
      });
      const json = (await res.json()) as { id?: string; error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Failed to create booking.');
        return;
      }
      setWizardOpen(false);
      setStep(1);
      await refresh();
      if (json.id) router.push(`/venue/bookings/${json.id}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            Bookings &amp; Events
          </h1>
          <p className="text-[13px] text-[var(--dx-text-secondary)]">
            Confirmed reservations, tentative holds, maintenance blocks, and event history.
          </p>
        </div>
        {canManage && (
          <Button onClick={() => { setError(null); setStep(1); setWizardOpen(true); }}>
            <Plus className="h-4 w-4" /> New booking
          </Button>
        )}
      </div>

      <Card>
        <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dx-text-muted)]" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search code, event or customer..." className="pl-8" />
          </div>
          <SelectNative value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-44">
            <option value="">All statuses</option>
            <option value="CONFIRMED">Confirmed</option>
            <option value="TENTATIVE_HOLD">Tentative Hold</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="COMPLETED">Completed</option>
            <option value="MAINTENANCE_BLOCK">Maintenance</option>
            <option value="CANCELLED">Cancelled</option>
            <option value="EXPIRED_HOLD">Expired Hold</option>
          </SelectNative>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full min-w-[800px] text-left text-[13px]">
            <thead className="border-y border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--dx-text-secondary)]">
              <tr>
                <th className="px-4 py-2.5">Code</th>
                <th className="px-4 py-2.5">Event &amp; Customer</th>
                <th className="px-4 py-2.5">Hall(s)</th>
                <th className="px-4 py-2.5">Date (BS / AD)</th>
                <th className="px-4 py-2.5">Shift</th>
                <th className="px-4 py-2.5 text-right">Guests</th>
                {canViewFinancials && <th className="px-4 py-2.5 text-right">Advances</th>}
                <th className="px-4 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--dx-border)]">
              {filtered.map((b) => (
                <tr key={b.id} className="hover:bg-[var(--dx-surface-muted)]/60">
                  <td className="px-4 py-3 font-mono font-medium">
                    <Link href={`/venue/bookings/${b.id}`} className="text-[var(--dx-brand)] hover:underline">
                      {b.bookingCode}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-[var(--dx-navy)]">{b.eventTitle}</div>
                    <div className="text-[11.5px] text-[var(--dx-text-secondary)]">{b.customerName ?? b.eventType}</div>
                  </td>
                  <td className="px-4 py-3 text-[var(--dx-text-secondary)]">{b.hallNames.join(', ')}</td>
                  <td className="px-4 py-3 text-[var(--dx-text-secondary)]">
                    <div>{b.eventDateBs}</div>
                    <div className="text-[11px]">{b.eventDateAd}</div>
                  </td>
                  <td className="px-4 py-3">{b.shiftType.replace('_', ' ')}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{b.guaranteedGuests ?? '—'}</td>
                  {canViewFinancials && (
                    <td className="px-4 py-3 text-right tabular-nums font-medium text-[var(--dx-navy)]">
                      {fmt(b.advancesReceivedPaisa)}
                    </td>
                  )}
                  <td className="px-4 py-3">
                    <Badge tone={b.status === 'CONFIRMED' ? 'success' : b.status === 'TENTATIVE_HOLD' ? 'warning' : b.status === 'CANCELLED' ? 'danger' : 'neutral'}>
                      {b.status.replaceAll('_', ' ')}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* 5-Step Guided Booking Wizard */}
      {wizardOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b40]/45 p-4">
          <Card className="w-full max-w-2xl max-h-[92vh] overflow-y-auto shadow-xl">
            <CardHeader>
              <div>
                <CardTitle>New Booking Wizard — Step {step} of 5</CardTitle>
                <p className="text-[12px] text-[var(--dx-text-secondary)]">
                  {['Customer & Event', 'Hall, Date & Shift', 'Package & Guests', 'Schedule & Status', 'Review & Confirm'][step - 1]}
                </p>
              </div>
              <button type="button" onClick={() => setWizardOpen(false)}><X className="h-4 w-4" /></button>
            </CardHeader>
            <CardContent className="space-y-4">
              {error && (
                <div className="flex items-center gap-2 rounded-[6px] border border-[var(--dx-danger-border)] bg-[var(--dx-danger-soft)] px-3 py-2 text-[12.5px] text-[var(--dx-danger)]">
                  <AlertCircle className="h-4 w-4 shrink-0" /> <span>{error}</span>
                </div>
              )}

              {step === 1 && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1 sm:col-span-2">
                    <Label>Event title *</Label>
                    <Input required value={form.eventTitle} onChange={(e) => setForm((f) => ({ ...f, eventTitle: e.target.value }))} placeholder="Anisha & Suman Reception" />
                  </div>
                  <div className="space-y-1">
                    <Label>Customer</Label>
                    <SelectNative value={form.customerId} onChange={(e) => setForm((f) => ({ ...f, customerId: e.target.value }))}>
                      {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </SelectNative>
                  </div>
                  <div className="space-y-1">
                    <Label>Event type</Label>
                    <SelectNative value={form.eventType} onChange={(e) => setForm((f) => ({ ...f, eventType: e.target.value }))}>
                      {['WEDDING', 'RECEPTION', 'ENGAGEMENT', 'BRATABANDHA', 'BIRTHDAY', 'ANNIVERSARY', 'CORPORATE', 'CONFERENCE', 'SEMINAR', 'OTHER'].map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </SelectNative>
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label>Event date *</Label>
                      <Input type="date" value={form.eventDateAd} onChange={(e) => setForm((f) => ({ ...f, eventDateAd: e.target.value }))} />
                    </div>
                    <div className="space-y-1">
                      <Label>Shift</Label>
                      <SelectNative value={form.shiftType} onChange={(e) => setForm((f) => ({ ...f, shiftType: e.target.value }))}>
                        <option value="MORNING">Morning</option>
                        <option value="DAY">Day</option>
                        <option value="EVENING">Evening</option>
                        <option value="FULL_DAY">Full Day</option>
                        <option value="CUSTOM">Custom Time</option>
                      </SelectNative>
                    </div>
                  </div>
                  {form.shiftType === 'CUSTOM' && (
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label>Start Time</Label>
                        <Input type="time" value={form.startTime} onChange={(e) => setForm((f) => ({ ...f, startTime: e.target.value }))} />
                      </div>
                      <div className="space-y-1">
                        <Label>End Time</Label>
                        <Input type="time" value={form.endTime} onChange={(e) => setForm((f) => ({ ...f, endTime: e.target.value }))} />
                      </div>
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <Label>Select hall(s) (atomic multi-hall protection)</Label>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {halls.map((h) => {
                        const checked = form.hallIds.includes(h.id);
                        return (
                          <label key={h.id} className={`flex items-center gap-2 rounded-[6px] border p-2.5 text-[12.5px] cursor-pointer ${checked ? 'border-[var(--dx-brand)] bg-[var(--dx-brand-soft)]' : 'border-[var(--dx-border)]'}`}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  hallIds: e.target.checked ? [...f.hallIds, h.id] : f.hallIds.filter((id) => id !== h.id),
                                }))
                              }
                              className="accent-[var(--dx-brand)]"
                            />
                            <div>
                              <div className="font-medium text-[var(--dx-navy)]">{h.name}</div>
                              <div className="text-[11px] text-[var(--dx-text-secondary)]">Max {h.maxCapacity} guests</div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1 sm:col-span-2">
                    <Label>Package (snapshot saved at booking)</Label>
                    <SelectNative value={form.packageId} onChange={(e) => setForm((f) => ({ ...f, packageId: e.target.value }))}>
                      <option value="">No package selected</option>
                      {packages.map((p) => (
                        <option key={p.id} value={p.id}>{p.name} — Rs. {fmt(p.perPlatePricePaisa)}/plate (min {p.minGuests})</option>
                      ))}
                    </SelectNative>
                  </div>
                  <div className="space-y-1">
                    <Label>Guaranteed guests</Label>
                    <Input type="number" value={form.guaranteedGuests} onChange={(e) => setForm((f) => ({ ...f, guaranteedGuests: e.target.value, estimatedGuests: e.target.value }))} />
                  </div>
                  <div className="space-y-1">
                    <Label>Buffer guests</Label>
                    <Input type="number" value={form.bufferGuests} onChange={(e) => setForm((f) => ({ ...f, bufferGuests: e.target.value }))} />
                  </div>
                  {selectedPkg && (
                    <div className="sm:col-span-2 rounded-[6px] bg-[var(--dx-brand-soft)] px-3 py-2 text-[13px] font-semibold text-[var(--dx-brand)] tabular-nums">
                      Estimated package value ({estBillable} plates): Rs. {fmt(estFoodTotal)}
                    </div>
                  )}
                </div>
              )}

              {step === 4 && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label>Reservation status</Label>
                    <SelectNative value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}>
                      <option value="TENTATIVE_HOLD">Tentative Hold (auto-expires)</option>
                      <option value="CONFIRMED">Confirmed Booking</option>
                      <option value="MAINTENANCE_BLOCK">Maintenance Block</option>
                    </SelectNative>
                  </div>
                  {form.status === 'TENTATIVE_HOLD' && (
                    <div className="space-y-1">
                      <Label>Hold duration (hours)</Label>
                      <Input type="number" min={1} max={720} value={form.holdHours} onChange={(e) => setForm((f) => ({ ...f, holdHours: e.target.value }))} />
                    </div>
                  )}
                  <div className="space-y-1 sm:col-span-2">
                    <Label>Customer-visible notes</Label>
                    <Input value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} placeholder="Special arrangement or payment note" />
                  </div>
                </div>
              )}

              {step === 5 && (
                <div className="rounded-[6px] border border-[var(--dx-border)] bg-[var(--dx-surface-muted)] p-4 space-y-2 text-[13px]">
                  <div className="flex justify-between"><span className="text-[var(--dx-text-secondary)]">Event</span><span className="font-semibold">{form.eventTitle || '—'}</span></div>
                  <div className="flex justify-between"><span className="text-[var(--dx-text-secondary)]">Date / Shift</span><span>{form.eventDateAd} · {form.shiftType}</span></div>
                  <div className="flex justify-between"><span className="text-[var(--dx-text-secondary)]">Halls</span><span>{form.hallIds.length} hall(s)</span></div>
                  <div className="flex justify-between"><span className="text-[var(--dx-text-secondary)]">Status</span><Badge tone="success">{form.status}</Badge></div>
                  <div className="flex justify-between"><span className="text-[var(--dx-text-secondary)]">Est. Total</span><span className="font-bold tabular-nums">Rs. {fmt(estFoodTotal)}</span></div>
                  <p className="pt-2 text-[11.5px] text-[var(--dx-text-secondary)]">
                    PostgreSQL GiST exclusion constraints will verify zero time overlaps across all selected halls inside a single atomic transaction.
                  </p>
                </div>
              )}

              <div className="flex justify-between pt-2 border-t border-[var(--dx-border)]">
                <Button variant="outline" onClick={() => setStep((s) => Math.max(1, s - 1))} disabled={step === 1}>
                  Back
                </Button>
                {step < 5 ? (
                  <Button onClick={() => setStep((s) => Math.min(5, s + 1))}>Next step</Button>
                ) : (
                  <Button onClick={() => void handleSubmit()} disabled={busy || !form.eventTitle.trim() || form.hallIds.length === 0}>
                    <Check className="h-4 w-4" /> {busy ? 'Reserving...' : 'Confirm reservation'}
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
