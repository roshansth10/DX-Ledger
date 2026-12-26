'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import {
  ArrowUpRight,
  CalendarCheck,
  Clock,
  Landmark,
  Inbox,
  FilePlus2,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatNpr, type NumberGrouping } from '@/lib/money';
import { formatDualDate } from '@/lib/nepali-date';
import type { DashboardData, DashboardRange } from '@/modules/core/dashboard';
import { cn } from '@/lib/utils';

interface DashboardClientProps {
  initialData: DashboardData;
  numberFormat: NumberGrouping;
  tenantName: string;
}

const RANGE_OPTIONS: Array<{ value: DashboardRange; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'month', label: 'This Month' },
  { value: 'fy', label: 'Fiscal Year' },
];

function formatCompactAxis(val: number, grouping: NumberGrouping): string {
  if (val === 0) return '0';
  if (grouping === 'SOUTH_ASIA') {
    if (val >= 10000000) return `${(val / 10000000).toFixed(1).replace(/\.0$/, '')}Cr`;
    if (val >= 100000) return `${(val / 100000).toFixed(1).replace(/\.0$/, '')}L`;
    if (val >= 1000) return `${Math.round(val / 1000)}K`;
    return String(val);
  }
  if (val >= 1000000) return `${(val / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
  if (val >= 1000) return `${Math.round(val / 1000)}K`;
  return String(val);
}

export function DashboardClient({
  initialData,
  numberFormat,
  tenantName,
}: DashboardClientProps) {
  const [data, setData] = React.useState<DashboardData>(initialData);
  const [loading, setLoading] = React.useState(false);

  async function handleRangeChange(next: DashboardRange) {
    if (next === data.range) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/dashboard?range=${next}`);
      if (res.ok) {
        const json = (await res.json()) as DashboardData;
        setData(json);
      }
    } finally {
      setLoading(false);
    }
  }

  const f = data.financials;
  const v = data.venue;

  const fmt = (paisaStr: string) =>
    formatNpr(BigInt(paisaStr), { grouping: numberFormat, includeSymbol: false });

  return (
    <div className="mx-auto max-w-[1380px] space-y-5">
      {/* Page header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold leading-7 tracking-[-0.02em] text-[var(--dx-navy)]">
            Overview
          </h1>
          <p className="mt-0.5 text-[12.5px] text-[var(--dx-text-secondary)] tabular-nums">
            {tenantName} &middot; {data.todayBs} ({data.todayAd}) &middot; FY {data.fiscalYearCode}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-[6px] border border-[var(--dx-border)] bg-[var(--dx-surface)] p-0.5">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => handleRangeChange(opt.value)}
                disabled={loading}
                className={cn(
                  'rounded-[4px] px-2.5 py-1 text-[12px] font-medium transition-colors cursor-pointer',
                  data.range === opt.value
                    ? 'bg-[var(--dx-brand-soft)] text-[var(--dx-brand)]'
                    : 'text-[var(--dx-text-secondary)] hover:text-[var(--dx-navy)]',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {data.canViewFinancials && (
            <Button asChild size="md">
              <Link href="/invoices">
                <FilePlus2 className="h-4 w-4" />
                <span>Create invoice</span>
              </Link>
            </Button>
          )}
        </div>
      </div>

      {/* Financial KPI strip (hidden for KITCHEN_EVENT_STAFF) */}
      {f && (
        <>
          <div
            className={cn(
              'grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4 transition-opacity',
              loading && 'opacity-60',
            )}
          >
            <KpiCard
              label="Invoiced Sales"
              value={fmt(f.periodInvoicedPaisa)}
              sub={`Today: NPR ${fmt(f.todayInvoicedPaisa)}`}
              currency
            />
            <KpiCard
              label="Collected Payments"
              value={fmt(f.collectedCashPaisa)}
              sub={`Includes advances: NPR ${fmt(f.advancesHeldPaisa)}`}
              currency
              accent
            />
            <KpiCard
              label="Outstanding Receivables"
              value={fmt(f.outstandingBalancePaisa)}
              sub={`Deposits held separately: NPR ${fmt(f.securityDepositsHeldPaisa)}`}
              currency
            />
            <KpiCard
              label="Recorded Expenses"
              value={fmt(f.expensesPaisa)}
              sub={`FY ${data.fiscalYearCode} (${data.range === 'today' ? 'Today' : data.range === 'month' ? 'This Month' : 'Full Year'})`}
              currency
            />
          </div>

          {/* Chart + Upcoming Due Dates */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader className="flex-wrap gap-2">
                <CardTitle>Invoiced Sales vs Collected Cash</CardTitle>
                <div className="flex items-center gap-3 text-[11.5px] font-medium text-[var(--dx-text-secondary)]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-[2px] bg-[var(--dx-chart-invoiced)]" />
                    Invoiced
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-[2px] bg-[var(--dx-chart-collected)]" />
                    Collected
                  </span>
                </div>
              </CardHeader>
              <CardContent>
                {f.trend.length === 0 ? (
                  <div className="flex h-60 items-center justify-center text-[13px] text-[var(--dx-text-secondary)]">
                    No financial transactions recorded for this period.
                  </div>
                ) : (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={f.trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={6}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--dx-border)" vertical={false} />
                        <XAxis
                          dataKey="label"
                          tick={{ fontSize: 12, fill: 'var(--dx-text-secondary)' }}
                          axisLine={{ stroke: 'var(--dx-border)' }}
                          tickLine={false}
                        />
                        <YAxis
                          tick={{ fontSize: 11, fill: 'var(--dx-text-secondary)' }}
                          axisLine={false}
                          tickLine={false}
                          width={46}
                          tickFormatter={(val: number) => formatCompactAxis(val, numberFormat)}
                        />
                        <Tooltip
                          cursor={{ fill: 'var(--dx-surface-muted)' }}
                          contentStyle={{
                            backgroundColor: 'var(--dx-surface)',
                            borderColor: 'var(--dx-border)',
                            borderRadius: '6px',
                            fontSize: '12px',
                            color: 'var(--dx-navy)',
                          }}
                          formatter={(value: unknown) =>
                            `NPR ${formatNpr(BigInt(Math.round(Number(value ?? 0))) * 100n, { grouping: numberFormat })}`
                          }
                        />
                        <Bar
                          dataKey="invoiced"
                          name="Invoiced Sales"
                          fill="var(--dx-chart-invoiced)"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={48}
                          isAnimationActive={false}
                        />
                        <Bar
                          dataKey="collected"
                          name="Collected Cash"
                          fill="var(--dx-chart-collected)"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={48}
                          isAnimationActive={false}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Upcoming Due Dates</CardTitle>
                <Link
                  href="/invoices"
                  className="inline-flex items-center gap-0.5 text-[12px] font-medium text-[var(--dx-brand)] hover:underline"
                >
                  View all <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </CardHeader>
              <CardContent className="p-0">
                {f.upcomingDue.length === 0 ? (
                  <div className="px-4 py-10 text-center text-[13px] text-[var(--dx-text-secondary)]">
                    All issued invoices are settled.
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--dx-border)]">
                    {f.upcomingDue.map((row) => (
                      <div key={row.id} className="flex items-center justify-between gap-3 px-4 py-3">
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-medium text-[var(--dx-navy)]">
                            {row.customerName}
                          </div>
                          <div className="text-[11.5px] text-[var(--dx-text-secondary)] font-mono">
                            {row.invoiceNumber} &middot; Due {row.dueDateAd}
                          </div>
                        </div>
                        <div className="shrink-0 text-right tabular-nums text-[13px] font-semibold text-[var(--dx-navy)]">
                          {fmt(row.balancePaisa)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Recent Transactions (Table on tablet/desktop, compact stacked cards on mobile) */}
          <Card>
            <CardHeader>
              <CardTitle>Recent Issued Documents</CardTitle>
              <Badge tone="neutral">NPR</Badge>
            </CardHeader>
            <div className="sm:hidden divide-y divide-[var(--dx-border)]">
              {f.recentTransactions.length === 0 ? (
                <div className="px-4 py-8 text-center text-[13px] text-[var(--dx-text-secondary)]">
                  No issued invoices found.
                </div>
              ) : (
                f.recentTransactions.map((tx) => {
                  const dual = formatDualDate(tx.dateAd);
                  return (
                    <div key={tx.id} className="px-4 py-3 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[12px] font-medium text-[var(--dx-brand)]">
                          {tx.invoiceNumber}
                        </span>
                        <Badge
                          tone={
                            tx.status === 'PAID'
                              ? 'success'
                              : tx.status === 'PARTIAL'
                                ? 'warning'
                                : 'danger'
                          }
                        >
                          {tx.status}
                        </Badge>
                      </div>
                      <div className="text-[13px] font-medium text-[var(--dx-navy)]">
                        {tx.customerName}
                      </div>
                      <div className="flex items-end justify-between gap-2 pt-0.5 tabular-nums">
                        <div className="text-[11.5px] text-[var(--dx-text-secondary)]">
                          {dual.bs} <span className="opacity-75">({dual.ad})</span>
                        </div>
                        <div className="text-right">
                          <div className="text-[13px] font-semibold text-[var(--dx-navy)]">
                            {fmt(tx.totalPaisa)}
                          </div>
                          <div className="text-[11px] text-[var(--dx-text-secondary)]">
                            Alloc: {fmt(tx.paidPaisa)}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="border-b border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--dx-text-secondary)]">
                  <tr>
                    <th className="px-4 py-2.5">Invoice #</th>
                    <th className="px-4 py-2.5">Customer</th>
                    <th className="px-4 py-2.5">Date (BS / AD)</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Total (NPR)</th>
                    <th className="px-4 py-2.5 text-right">Allocated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--dx-border)]">
                  {f.recentTransactions.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-[var(--dx-text-secondary)]">
                        No issued invoices found.
                      </td>
                    </tr>
                  ) : (
                    f.recentTransactions.map((tx) => {
                      const dual = formatDualDate(tx.dateAd);
                      return (
                        <tr key={tx.id} className="hover:bg-[var(--dx-surface-muted)]/60">
                          <td className="px-4 py-2.5 font-mono text-[12.5px] font-medium text-[var(--dx-brand)] whitespace-nowrap">
                            {tx.invoiceNumber}
                          </td>
                          <td className="px-4 py-2.5 font-medium text-[var(--dx-navy)]">
                            {tx.customerName}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap tabular-nums">
                            <div className="text-[12.5px] text-[var(--dx-navy)]">{dual.bs}</div>
                            <div className="text-[11px] text-[var(--dx-text-secondary)]">{dual.ad}</div>
                          </td>
                          <td className="px-4 py-2.5">
                            <Badge
                              tone={
                                tx.status === 'PAID'
                                  ? 'success'
                                  : tx.status === 'PARTIAL'
                                    ? 'warning'
                                    : 'danger'
                              }
                            >
                              {tx.status}
                            </Badge>
                          </td>
                          <td className="px-4 py-2.5 text-right font-medium tabular-nums text-[var(--dx-navy)] whitespace-nowrap">
                            {fmt(tx.totalPaisa)}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-[var(--dx-text-secondary)] whitespace-nowrap">
                            {fmt(tx.paidPaisa)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      {/* Conditional Venue Operations Section (never rendered when venue_banquet disabled) */}
      {data.venueEnabled && v && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-[var(--dx-navy)]">
              Venue Operations
            </h2>
            <Link
              href="/venue/calendar"
              className="text-[12.5px] font-medium text-[var(--dx-brand)] hover:underline"
            >
              Open booking calendar
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <MetricTile icon={CalendarCheck} label="Today's Events" value={String(v.todaysEventsCount)} />
            <MetricTile icon={Clock} label="Upcoming Bookings" value={String(v.upcomingBookingsCount)} />
            <MetricTile icon={Inbox} label="Pending Inquiries" value={String(v.pendingInquiriesCount)} />
            <MetricTile icon={Landmark} label="Active Halls" value={String(v.totalHallsCount)} />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Upcoming Event Schedule</CardTitle>
              <Badge tone="neutral">Operational View</Badge>
            </CardHeader>
            <div className="sm:hidden divide-y divide-[var(--dx-border)]">
              {v.upcomingEvents.length === 0 ? (
                <div className="px-4 py-8 text-center text-[13px] text-[var(--dx-text-secondary)]">
                  No upcoming bookings scheduled.
                </div>
              ) : (
                v.upcomingEvents.map((ev) => {
                  const dual = formatDualDate(ev.dateAd);
                  return (
                    <div key={ev.id} className="px-4 py-3 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[12px] font-medium text-[var(--dx-brand)]">
                          {ev.bookingCode}
                        </span>
                        <Badge tone={ev.status === 'CONFIRMED' ? 'success' : 'warning'}>
                          {ev.status === 'CONFIRMED' ? 'Confirmed' : 'Tentative Hold'}
                        </Badge>
                      </div>
                      <div className="text-[13px] font-medium text-[var(--dx-navy)]">{ev.eventTitle}</div>
                      <div className="text-[12px] text-[var(--dx-text-secondary)]">
                        {ev.hallName} &middot; {ev.shiftType.replace('_', ' ')} &middot; {ev.guaranteedGuests ?? '—'} guests
                      </div>
                      <div className="text-[11.5px] text-[var(--dx-text-secondary)] tabular-nums">
                        {dual.bs} <span className="opacity-75">({dual.ad})</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="border-b border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--dx-text-secondary)]">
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
                  {v.upcomingEvents.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-[var(--dx-text-secondary)]">
                        No upcoming bookings scheduled.
                      </td>
                    </tr>
                  ) : (
                    v.upcomingEvents.map((ev) => {
                      const dual = formatDualDate(ev.dateAd);
                      return (
                        <tr key={ev.id} className="hover:bg-[var(--dx-surface-muted)]/60">
                          <td className="px-4 py-2.5 font-mono text-[12px] font-medium text-[var(--dx-brand)] whitespace-nowrap">
                            {ev.bookingCode}
                          </td>
                          <td className="px-4 py-2.5 font-medium text-[var(--dx-navy)]">{ev.eventTitle}</td>
                          <td className="px-4 py-2.5 text-[var(--dx-text-secondary)]">{ev.hallName}</td>
                          <td className="px-4 py-2.5 tabular-nums whitespace-nowrap">
                            <div className="text-[12.5px] text-[var(--dx-navy)]">{dual.bs}</div>
                            <div className="text-[11px] text-[var(--dx-text-secondary)]">{dual.ad}</div>
                          </td>
                          <td className="px-4 py-2.5 text-[12px]">{ev.shiftType.replace('_', ' ')}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums">
                            {ev.guaranteedGuests ?? '—'}
                          </td>
                          <td className="px-4 py-2.5">
                            <Badge tone={ev.status === 'CONFIRMED' ? 'success' : 'warning'}>
                              {ev.status === 'CONFIRMED' ? 'Confirmed' : 'Tentative Hold'}
                            </Badge>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  currency,
  accent,
}: {
  label: string;
  value: string;
  sub: string;
  currency?: boolean;
  accent?: boolean;
}) {
  return (
    <Card className={cn(accent && 'border-[#bfe3d0] bg-[var(--dx-brand-soft)]/50 dark:border-[#245940]')}>
      <CardContent className="p-4">
        <div className="text-[12px] font-medium text-[var(--dx-text-secondary)]">{label}</div>
        <div className="mt-1.5 flex items-baseline gap-1.5 tabular-nums">
          {currency && (
            <span className="text-[12px] font-medium text-[var(--dx-text-secondary)]">NPR</span>
          )}
          <span
            className={cn(
              'text-[22px] font-semibold tracking-[-0.02em] leading-7',
              accent ? 'text-[var(--dx-brand)]' : 'text-[var(--dx-navy)]',
            )}
          >
            {value}
          </span>
        </div>
        <div className="mt-1 text-[11.5px] text-[var(--dx-text-secondary)] tabular-nums truncate">
          {sub}
        </div>
      </CardContent>
    </Card>
  );
}

function MetricTile({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
}) {
  return (
    <Card>
      <CardContent className="flex items-center gap-3 p-3.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] bg-[var(--dx-surface-muted)] text-[var(--dx-navy)]">
          <Icon className="h-4 w-4" />
        </span>
        <div>
          <div className="text-[11.5px] font-medium text-[var(--dx-text-secondary)]">{label}</div>
          <div className="text-[18px] font-semibold tabular-nums text-[var(--dx-navy)] leading-6">
            {value}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
