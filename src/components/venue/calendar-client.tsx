'use client';

import * as React from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, Plus, Calendar as CalIcon, AlertCircle, Sparkles } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { SelectNative } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatNpr, type NumberGrouping } from '@/lib/money';
import { adToBs, formatBsIso } from '@/lib/nepali-date';
import type { BookingSummaryDto } from '@/modules/venue/bookings';

interface HallOption {
  id: string;
  name: string;
  branchId: string;
}

interface LaganItem {
  id: string;
  dateAd: string;
  dateBs: string;
  label: string;
}

const STATUS_STYLE: Record<string, { bg: string; label: string; tone: 'success' | 'warning' | 'info' | 'neutral' | 'danger' }> = {
  CONFIRMED: { bg: 'bg-[var(--dx-brand-soft)] border-[var(--dx-brand)]/35 text-[var(--dx-brand)]', label: 'Confirmed', tone: 'success' },
  TENTATIVE_HOLD: { bg: 'bg-[var(--dx-warn-soft)] border-[var(--dx-warn-border)] text-[var(--dx-warn)]', label: 'Tentative Hold', tone: 'warning' },
  IN_PROGRESS: { bg: 'bg-[var(--dx-info-soft)] border-[var(--dx-info-border)] text-[var(--dx-info)]', label: 'In Progress', tone: 'info' },
  MAINTENANCE_BLOCK: { bg: 'bg-[var(--dx-surface-muted)] border-[var(--dx-border)] text-[var(--dx-navy)]', label: 'Maintenance', tone: 'neutral' },
  COMPLETED: { bg: 'bg-[var(--dx-surface-muted)] border-[var(--dx-border)] text-[var(--dx-text-secondary)]', label: 'Completed', tone: 'neutral' },
  CANCELLED: { bg: 'bg-[var(--dx-danger-soft)] border-[var(--dx-danger-border)] text-[var(--dx-danger)]', label: 'Cancelled', tone: 'danger' },
  EXPIRED_HOLD: { bg: 'bg-[var(--dx-surface-muted)] border-[var(--dx-border)] text-[var(--dx-text-secondary)]', label: 'Expired Hold', tone: 'neutral' },
  DRAFT: { bg: 'bg-[var(--dx-surface-muted)] border-[var(--dx-border)] text-[var(--dx-text-secondary)]', label: 'Draft', tone: 'neutral' },
};

function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function CalendarClient({
  initialBookings,
  initialLagans,
  halls,
  branches,
  todayAd,
  numberFormat,
  canViewFinancials,
  canManage,
}: {
  initialBookings: BookingSummaryDto[];
  initialLagans: LaganItem[];
  halls: HallOption[];
  branches: Array<{ id: string; name: string }>;
  todayAd: string;
  numberFormat: NumberGrouping;
  canViewFinancials: boolean;
  canManage: boolean;
}) {
  const [bookings, setBookings] = React.useState(initialBookings);
  const [lagans, setLagans] = React.useState(initialLagans);
  const [view, setView] = React.useState<'day' | 'week' | 'month'>('week');
  const [calMode, setCalMode] = React.useState<'BS' | 'AD'>('BS');
  const [anchorDate, setAnchorDate] = React.useState(todayAd);
  const [branchId, setBranchId] = React.useState('');
  const [hallId, setHallId] = React.useState('');
  const [selected, setSelected] = React.useState<BookingSummaryDto | null>(
    initialBookings.find((b) => b.eventDateAd >= todayAd && b.status !== 'CANCELLED') ??
      initialBookings[0] ??
      null,
  );
  const [error, setError] = React.useState<string | null>(null);

  const fmt = (p?: string) => formatNpr(BigInt(p ?? '0'), { grouping: numberFormat });
  const laganMap = React.useMemo(() => new Map(lagans.map((l) => [l.dateAd, l])), [lagans]);

  const visibleDates = React.useMemo(() => {
    if (view === 'day') return [anchorDate];
    if (view === 'week') {
      return Array.from({ length: 7 }, (_, i) => addDaysIso(anchorDate, i - 1));
    }
    const [y, m] = anchorDate.split('-').map(Number);
    const first = `${y}-${String(m).padStart(2, '0')}-01`;
    const daysInMonth = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
    return Array.from({ length: daysInMonth }, (_, i) => addDaysIso(first, i));
  }, [view, anchorDate]);

  const visibleHalls = React.useMemo(
    () =>
      halls.filter((h) => {
        if (branchId && h.branchId !== branchId) return false;
        if (hallId && h.id !== hallId) return false;
        return true;
      }),
    [halls, branchId, hallId],
  );

  async function refresh(nextBranch = branchId, nextHall = hallId, anchor = anchorDate) {
    setError(null);
    const from = addDaysIso(anchor, -35);
    const to = addDaysIso(anchor, 45);
    const qs = new URLSearchParams({ dateFrom: from, dateTo: to });
    if (nextBranch) qs.set('branchId', nextBranch);
    if (nextHall) qs.set('hallId', nextHall);
    const res = await fetch(`/api/venue/calendar?${qs.toString()}`);
    if (!res.ok) {
      setError('Failed to load calendar availability.');
      return;
    }
    const json = (await res.json()) as { bookings: BookingSummaryDto[]; laganDates: LaganItem[] };
    setBookings(json.bookings);
    setLagans(json.laganDates);
  }

  function shiftRange(dir: -1 | 1) {
    const step = view === 'day' ? 1 : view === 'week' ? 7 : 30;
    const next = addDaysIso(anchorDate, dir * step);
    setAnchorDate(next);
    void refresh(branchId, hallId, next);
  }

  const labelForDate = (adIso: string) => {
    if (calMode === 'BS') {
      try {
        return formatBsIso(adToBs(adIso));
      } catch {
        return adIso;
      }
    }
    return adIso;
  };

  const confirmedCount = bookings.filter((b) => b.status === 'CONFIRMED').length;
  const holdCount = bookings.filter((b) => b.status === 'TENTATIVE_HOLD').length;
  const maintCount = bookings.filter((b) => b.status === 'MAINTENANCE_BLOCK').length;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            Booking Calendar
          </h1>
          <p className="text-[13px] text-[var(--dx-text-secondary)]">
            Multi-hall availability guarded by PostgreSQL GiST exclusion constraints (zero double bookings).
          </p>
        </div>
        {canManage && (
          <Link
            href="/venue/bookings?new=1"
            className="inline-flex h-9 items-center gap-1.5 rounded-[6px] bg-[var(--dx-brand)] px-3.5 text-[13px] font-medium text-white hover:opacity-95"
          >
            <Plus className="h-4 w-4" /> New booking
          </Link>
        )}
      </div>

      {/* Compact Summary Strip */}
      <div className="grid grid-cols-3 gap-3 sm:max-w-lg">
        <div className="rounded-[8px] border border-[var(--dx-border)] bg-[var(--dx-surface)] px-3 py-2">
          <div className="text-[10.5px] uppercase text-[var(--dx-text-muted)]">Confirmed</div>
          <div className="text-[18px] font-semibold text-[var(--dx-brand)] tabular-nums">{confirmedCount}</div>
        </div>
        <div className="rounded-[8px] border border-[var(--dx-border)] bg-[var(--dx-surface)] px-3 py-2">
          <div className="text-[10.5px] uppercase text-[var(--dx-text-muted)]">Tentative Holds</div>
          <div className="text-[18px] font-semibold text-[var(--dx-warn)] tabular-nums">{holdCount}</div>
        </div>
        <div className="rounded-[8px] border border-[var(--dx-border)] bg-[var(--dx-surface)] px-3 py-2">
          <div className="text-[10.5px] uppercase text-[var(--dx-text-muted)]">Maintenance</div>
          <div className="text-[18px] font-semibold text-[var(--dx-navy)] tabular-nums">{maintCount}</div>
        </div>
      </div>

      {/* Toolbar */}
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-2.5 p-3">
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="outline" onClick={() => shiftRange(-1)} aria-label="Previous period">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button size="sm" variant="outline" onClick={() => { setAnchorDate(todayAd); void refresh(branchId, hallId, todayAd); }}>
              Today
            </Button>
            <Button size="sm" variant="outline" onClick={() => shiftRange(1)} aria-label="Next period">
              <ChevronRight className="h-4 w-4" />
            </Button>
            <span className="ml-2 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--dx-navy)] tabular-nums">
              <CalIcon className="h-3.5 w-3.5 text-[var(--dx-text-secondary)]" />
              {labelForDate(anchorDate)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SelectNative
              value={branchId}
              onChange={(e) => { setBranchId(e.target.value); void refresh(e.target.value, hallId); }}
              className="h-8 w-40 text-[12px]"
            >
              <option value="">All branches</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </SelectNative>
            <SelectNative
              value={hallId}
              onChange={(e) => { setHallId(e.target.value); void refresh(branchId, e.target.value); }}
              className="h-8 w-40 text-[12px]"
            >
              <option value="">All halls</option>
              {halls.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </SelectNative>
            <div className="inline-flex rounded-[6px] border border-[var(--dx-border)] overflow-hidden text-[12px]">
              {(['day', 'week', 'month'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setView(v)}
                  className={`px-2.5 h-8 font-medium capitalize cursor-pointer ${
                    view === v ? 'bg-[var(--dx-brand)] text-white' : 'bg-[var(--dx-surface)] text-[var(--dx-navy)]'
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>
            <div className="inline-flex rounded-[6px] border border-[var(--dx-border)] overflow-hidden text-[12px]">
              {(['BS', 'AD'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setCalMode(m)}
                  className={`px-2.5 h-8 font-medium cursor-pointer ${
                    calMode === m ? 'bg-[var(--dx-brand)] text-white' : 'bg-[var(--dx-surface)] text-[var(--dx-navy)]'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      {error && (
        <div className="flex items-center gap-2 rounded-[6px] border border-[var(--dx-danger-border)] bg-[var(--dx-danger-soft)] px-3 py-2 text-[12.5px] text-[var(--dx-danger)]">
          <AlertCircle className="h-4 w-4" /> <span>{error}</span>
        </div>
      )}

      {/* Main Split View: Calendar + Contextual Detail Drawer */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_320px]">
        {/* Desktop Multi-Hall Grid */}
        <Card className="hidden md:block overflow-hidden">
          <div className="overflow-x-auto">
            {view === 'month' ? (
              <div className="grid grid-cols-7 divide-x divide-y divide-[var(--dx-border)] text-[12px]">
                {visibleDates.map((d) => {
                  const dayItems = bookings.filter((b) => b.eventDateAd === d);
                  const lagan = laganMap.get(d);
                  return (
                    <div key={d} className="min-h-[104px] p-2 space-y-1 bg-[var(--dx-surface)]">
                      <div className="flex items-center justify-between">
                        <span className={`text-[11px] font-semibold tabular-nums ${d === todayAd ? 'text-[var(--dx-brand)]' : 'text-[var(--dx-text-secondary)]'}`}>
                          {labelForDate(d).slice(-5)}
                        </span>
                        {lagan && (
                          <span title={lagan.label} className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1 py-0.5 text-[9.5px] font-medium text-amber-800">
                            <Sparkles className="h-2.5 w-2.5" /> Lagan
                          </span>
                        )}
                      </div>
                      {dayItems.slice(0, 3).map((b) => {
                        const st = STATUS_STYLE[b.status] ?? STATUS_STYLE.DRAFT!;
                        return (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => setSelected(b)}
                            className={`w-full truncate rounded border px-1.5 py-0.5 text-left text-[10.5px] font-medium cursor-pointer ${st.bg}`}
                          >
                            {b.shiftType[0]} · {b.eventTitle}
                          </button>
                        );
                      })}
                      {dayItems.length > 3 && (
                        <div className="text-[10px] text-[var(--dx-text-muted)]">+{dayItems.length - 3} more</div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <table className="w-full border-collapse text-left text-[12px]">
                <thead>
                  <tr className="border-b border-[var(--dx-border)] bg-[var(--dx-surface-muted)]">
                    <th className="sticky left-0 z-10 w-44 bg-[var(--dx-surface-muted)] px-3 py-2.5 font-semibold text-[var(--dx-navy)]">
                      Hall
                    </th>
                    {visibleDates.map((d) => {
                      const lagan = laganMap.get(d);
                      return (
                        <th key={d} className="min-w-[140px] border-l border-[var(--dx-border)] px-2.5 py-2 font-medium">
                          <div className={`tabular-nums ${d === todayAd ? 'font-bold text-[var(--dx-brand)]' : 'text-[var(--dx-navy)]'}`}>
                            {labelForDate(d)}
                          </div>
                          <div className="text-[10.5px] text-[var(--dx-text-muted)] flex items-center gap-1">
                            <span>{calMode === 'BS' ? d : formatBsIso(adToBs(d))}</span>
                            {lagan && <span className="rounded bg-amber-100 px-1 text-[9.5px] text-amber-800">Lagan</span>}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--dx-border)]">
                  {visibleHalls.map((h) => (
                    <tr key={h.id}>
                      <td className="sticky left-0 z-10 bg-[var(--dx-surface)] px-3 py-3 font-medium text-[var(--dx-navy)] align-top border-r border-[var(--dx-border)]">
                        {h.name}
                      </td>
                      {visibleDates.map((d) => {
                        const cellBookings = bookings.filter(
                          (b) => b.eventDateAd === d && b.hallIds.includes(h.id),
                        );
                        return (
                          <td key={d} className="border-l border-[var(--dx-border)] p-1.5 align-top space-y-1.5 min-h-[82px]">
                            {cellBookings.length === 0 ? (
                              <span className="text-[10.5px] text-[var(--dx-text-muted)] px-1">Available</span>
                            ) : (
                              cellBookings.map((b) => {
                                const st = STATUS_STYLE[b.status] ?? STATUS_STYLE.DRAFT!;
                                return (
                                  <button
                                    key={b.id}
                                    type="button"
                                    onClick={() => setSelected(b)}
                                    className={`w-full rounded-[6px] border p-2 text-left transition-opacity hover:opacity-90 cursor-pointer ${st.bg} ${
                                      selected?.id === b.id ? 'ring-2 ring-[var(--dx-brand)]' : ''
                                    }`}
                                  >
                                    <div className="font-semibold text-[11px] truncate">{b.eventTitle}</div>
                                    <div className="mt-0.5 text-[10px] opacity-85">
                                      {b.shiftType.replace('_', ' ')} · {st.label}
                                    </div>
                                    {b.guaranteedGuests ? (
                                      <div className="text-[10px] opacity-75 tabular-nums">{b.guaranteedGuests} guests</div>
                                    ) : null}
                                  </button>
                                );
                              })
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Card>

        {/* Mobile Agenda View */}
        <div className="md:hidden space-y-2.5">
          {bookings.length === 0 ? (
            <Card><CardContent className="p-6 text-center text-[13px] text-[var(--dx-text-secondary)]">No bookings in range.</CardContent></Card>
          ) : (
            bookings.map((b) => {
              const st = STATUS_STYLE[b.status] ?? STATUS_STYLE.DRAFT!;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setSelected(b)}
                  className="w-full text-left rounded-[8px] border border-[var(--dx-border)] bg-[var(--dx-surface)] p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11.5px] font-medium text-[var(--dx-brand)]">{b.bookingCode}</span>
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </div>
                  <div className="font-semibold text-[13.5px] text-[var(--dx-navy)]">{b.eventTitle}</div>
                  <div className="text-[12px] text-[var(--dx-text-secondary)]">
                    {b.hallNames.join(', ')} · {labelForDate(b.eventDateAd)} · {b.shiftType.replace('_', ' ')}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Contextual Selected Booking Detail Panel */}
        <Card className="h-fit xl:sticky xl:top-20">
          <CardHeader>
            <CardTitle>Booking Details</CardTitle>
            {selected && (
              <Badge tone={(STATUS_STYLE[selected.status] ?? STATUS_STYLE.DRAFT!).tone}>
                {(STATUS_STYLE[selected.status] ?? STATUS_STYLE.DRAFT!).label}
              </Badge>
            )}
          </CardHeader>
          <CardContent className="space-y-3 text-[12.5px]">
            {!selected ? (
              <p className="text-[var(--dx-text-secondary)]">Select any booking slot on the calendar to inspect details.</p>
            ) : (
              <>
                <div>
                  <div className="font-mono text-[11.5px] text-[var(--dx-brand)]">{selected.bookingCode}</div>
                  <div className="text-[15px] font-semibold text-[var(--dx-navy)]">{selected.eventTitle}</div>
                  <div className="text-[var(--dx-text-secondary)]">{selected.eventType.replaceAll('_', ' ')}</div>
                </div>
                <div className="divide-y divide-[var(--dx-border)] rounded-[6px] border border-[var(--dx-border)] px-3">
                  <DetailRow label="Customer" value={selected.customerName ?? '—'} />
                  <DetailRow label="Hall(s)" value={selected.hallNames.join(', ')} />
                  <DetailRow label="Date" value={`${selected.eventDateBs} BS`} />
                  <DetailRow label="Shift" value={selected.shiftType.replace('_', ' ')} />
                  <DetailRow label="Guests" value={selected.guaranteedGuests ? `${selected.guaranteedGuests} (+${selected.bufferGuests})` : '—'} />
                </div>

                {canViewFinancials && (
                  <div className="divide-y divide-[var(--dx-border)] rounded-[6px] bg-[var(--dx-surface-muted)] px-3">
                    <DetailRow label="Estimated quote" value={`Rs. ${fmt(selected.estimatedTotalPaisa)}`} />
                    <DetailRow label="Advances received" value={`Rs. ${fmt(selected.advancesReceivedPaisa)}`} />
                    <DetailRow label="Invoiced (issued)" value={`Rs. ${fmt(selected.invoicedTotalPaisa)}`} />
                    <DetailRow label="Est. remaining" value={`Rs. ${fmt(selected.remainingEstimatedPaisa)}`} />
                  </div>
                )}

                <div className="flex flex-col gap-2 pt-1">
                  <Link
                    href={`/venue/bookings/${selected.id}`}
                    className="inline-flex h-9 items-center justify-center rounded-[6px] bg-[var(--dx-brand)] px-3 text-[12.5px] font-medium text-white hover:opacity-95"
                  >
                    Open Event Workspace
                  </Link>
                  {canManage && (
                    <Link
                      href={`/venue/event-orders`}
                      className="inline-flex h-8 items-center justify-center rounded-[6px] border border-[var(--dx-border)] bg-[var(--dx-surface)] px-3 text-[12px] font-medium text-[var(--dx-navy)] hover:bg-[var(--dx-surface-muted)]"
                    >
                      Banquet Event Order (BEO)
                    </Link>
                  )}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2 py-2 tabular-nums">
      <span className="text-[var(--dx-text-secondary)]">{label}</span>
      <span className="font-medium text-[var(--dx-navy)] text-right">{value}</span>
    </div>
  );
}
