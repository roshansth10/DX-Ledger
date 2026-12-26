'use client';

import * as React from 'react';
import Link from 'next/link';
import { CalendarDays, Plus, Inbox, Layers, ClipboardList, TrendingUp, Scale } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { formatNpr, type NumberGrouping } from '@/lib/money';

export interface VenueOverviewData {
  todayAd: string;
  hallsCount: number;
  todaysEventsCount: number;
  confirmedUpcomingCount: number;
  tentativeHoldsCount: number;
  expiringHoldsCount: number;
  pendingInquiriesCount: number;
  upcomingSiteVisitsCount: number;
  pendingSettlementsCount: number;
  occupancyPct: number;
  projectedBookingValuePaisa: string;
  actualInvoicedPaisa: string;
  outstandingInvoicedPaisa: string;
  bookingAdvancesPaisa: string;
  securityDepositsPaisa: string;
  monthlyContributionMarginPaisa: string;
  upcomingSchedule: Array<{
    id: string;
    bookingCode: string;
    eventTitle: string;
    hallName: string;
    eventDateBs: string;
    eventDateAd: string;
    shiftType: string;
    status: string;
    guaranteedGuests: number | null;
  }>;
}

const STATUS_TONE: Record<string, 'success' | 'warning' | 'info' | 'neutral' | 'danger'> = {
  CONFIRMED: 'success',
  TENTATIVE_HOLD: 'warning',
  IN_PROGRESS: 'info',
  MAINTENANCE_BLOCK: 'neutral',
  CANCELLED: 'danger',
  COMPLETED: 'neutral',
};

export function VenueOverviewClient({
  data,
  numberFormat,
}: {
  data: VenueOverviewData;
  numberFormat: NumberGrouping;
}) {
  const fmt = (p: string | bigint) => formatNpr(BigInt(p), { grouping: numberFormat });

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            Venue &amp; Banquet Overview
          </h1>
          <p className="text-[13px] text-[var(--dx-text-secondary)]">
            Projected bookings, actual invoiced sales, collected advances, and refundable deposits are strictly separated.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/venue/calendar"
            className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[var(--dx-border)] bg-[var(--dx-surface)] px-3 text-[13px] font-medium text-[var(--dx-navy)] hover:bg-[var(--dx-surface-muted)]"
          >
            <CalendarDays className="h-4 w-4" /> Calendar
          </Link>
          <Link
            href="/venue/bookings?new=1"
            className="inline-flex h-9 items-center gap-1.5 rounded-[6px] bg-[var(--dx-brand)] px-3.5 text-[13px] font-medium text-white hover:opacity-95"
          >
            <Plus className="h-4 w-4" /> New booking
          </Link>
        </div>
      </div>

      {/* Operational KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Today's Events" value={String(data.todaysEventsCount)} sub={`${data.hallsCount} active halls`} />
        <Kpi label="Confirmed Upcoming" value={String(data.confirmedUpcomingCount)} sub={`${data.occupancyPct}% monthly occupancy`} tone="brand" />
        <Kpi label="Tentative Holds" value={String(data.tentativeHoldsCount)} sub={`${data.expiringHoldsCount} expiring <24h`} />
        <Kpi label="Pending Inquiries" value={String(data.pendingInquiriesCount)} sub={`${data.upcomingSiteVisitsCount} site visits`} />
      </div>

      {/* Financial Separation KPI Strip */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        <Kpi label="Projected Booking Value" value={`Rs. ${fmt(data.projectedBookingValuePaisa)}`} sub="Estimate (not invoiced)" />
        <Kpi label="Actual Invoiced Sales" value={`Rs. ${fmt(data.actualInvoicedPaisa)}`} sub="Issued invoices only" />
        <Kpi label="Advances Collected" value={`Rs. ${fmt(data.bookingAdvancesPaisa)}`} sub={`Deposits held: Rs. ${fmt(data.securityDepositsPaisa)}`} tone="brand" />
        <Kpi label="Pending Settlements" value={String(data.pendingSettlementsCount)} sub={`Invoiced due: Rs. ${fmt(data.outstandingInvoicedPaisa)}`} />
        <Kpi label="Contribution Margin (Mo.)" value={`Rs. ${fmt(data.monthlyContributionMarginPaisa)}`} sub="Excl. overhead (not net profit)" />
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: 'Check Availability', href: '/venue/calendar', icon: CalendarDays },
          { label: 'New Inquiry', href: '/venue/inquiries', icon: Inbox },
          { label: 'Menus & Packages', href: '/venue/packages', icon: Layers },
          { label: 'Event Orders (BEO)', href: '/venue/event-orders', icon: ClipboardList },
          { label: 'Final Settlement', href: '/venue/settlement', icon: Scale },
          { label: 'Event Profitability', href: '/venue/profitability', icon: TrendingUp },
        ].map((q) => {
          const Icon = q.icon;
          return (
            <Link
              key={q.href}
              href={q.href}
              className="flex items-center gap-2 rounded-[8px] border border-[var(--dx-border)] bg-[var(--dx-surface)] px-3 py-2.5 text-[12.5px] font-medium text-[var(--dx-navy)] hover:bg-[var(--dx-surface-muted)]"
            >
              <Icon className="h-4 w-4 text-[var(--dx-brand)] shrink-0" />
              <span className="truncate">{q.label}</span>
            </Link>
          );
        })}
      </div>

      {/* Upcoming Schedule */}
      <Card>
        <CardHeader>
          <CardTitle>Upcoming Event Schedule</CardTitle>
          <Link href="/venue/bookings" className="text-[12px] font-medium text-[var(--dx-brand)] hover:underline">
            View all bookings
          </Link>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          {data.upcomingSchedule.length === 0 ? (
            <div className="py-10 text-center text-[13px] text-[var(--dx-text-secondary)]">
              No upcoming events scheduled.
            </div>
          ) : (
            <table className="w-full min-w-[680px] text-left text-[13px]">
              <thead className="border-y border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--dx-text-secondary)]">
                <tr>
                  <th className="px-4 py-2.5">Code</th>
                  <th className="px-4 py-2.5">Event</th>
                  <th className="px-4 py-2.5">Hall</th>
                  <th className="px-4 py-2.5">Date (BS / AD)</th>
                  <th className="px-4 py-2.5">Shift</th>
                  <th className="px-4 py-2.5 text-right">Guests</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dx-border)]">
                {data.upcomingSchedule.map((r) => (
                  <tr key={r.id} className="hover:bg-[var(--dx-surface-muted)]/60">
                    <td className="px-4 py-2.5 font-mono font-medium">
                      <Link href={`/venue/bookings/${r.id}`} className="text-[var(--dx-brand)] hover:underline">
                        {r.bookingCode}
                      </Link>
                    </td>
                    <td className="px-4 py-2.5 font-medium text-[var(--dx-navy)]">{r.eventTitle}</td>
                    <td className="px-4 py-2.5 text-[var(--dx-text-secondary)]">{r.hallName}</td>
                    <td className="px-4 py-2.5 text-[var(--dx-text-secondary)]">
                      <div>{r.eventDateBs}</div>
                      <div className="text-[11px]">{r.eventDateAd}</div>
                    </td>
                    <td className="px-4 py-2.5">{r.shiftType.replace('_', ' ')}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{r.guaranteedGuests ?? '—'}</td>
                    <td className="px-4 py-2.5">
                      <Badge tone={STATUS_TONE[r.status] ?? 'neutral'}>{r.status.replaceAll('_', ' ')}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: 'brand' }) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="text-[11.5px] text-[var(--dx-text-secondary)]">{label}</div>
        <div className={`mt-1 text-[19px] font-semibold tabular-nums ${tone === 'brand' ? 'text-[var(--dx-brand)]' : 'text-[var(--dx-navy)]'}`}>
          {value}
        </div>
        <div className="mt-0.5 text-[11px] text-[var(--dx-text-muted)]">{sub}</div>
      </CardContent>
    </Card>
  );
}
