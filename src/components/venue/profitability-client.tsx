'use client';

import * as React from 'react';
import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { formatNpr, type NumberGrouping } from '@/lib/money';
import type { EventProfitabilityRowDto } from '@/modules/venue/profitability';

export function ProfitabilityClient({
  rows,
  summary,
  labelNote,
  numberFormat,
}: {
  rows: EventProfitabilityRowDto[];
  summary: {
    recognizedRevenueExVatPaisa: string;
    totalDirectCostPaisa: string;
    contributionMarginPaisa: string;
    contributionMarginPct: string;
  };
  labelNote: string;
  numberFormat: NumberGrouping;
}) {
  const fmt = (p: string | bigint) => formatNpr(BigInt(p), { grouping: numberFormat });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
          Event Profitability — Contribution Margin
        </h1>
        <p className="text-[13px] text-[var(--dx-text-secondary)]">{labelNote}</p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Recognized Revenue (ex-VAT)" value={`Rs. ${fmt(summary.recognizedRevenueExVatPaisa)}`} />
        <Kpi label="Total Direct Costs" value={`Rs. ${fmt(summary.totalDirectCostPaisa)}`} />
        <Kpi label="Event Contribution Margin" value={`Rs. ${fmt(summary.contributionMarginPaisa)}`} tone="brand" />
        <Kpi label="Margin %" value={`${summary.contributionMarginPct}%`} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Event-Level Breakdown ({rows.length})</CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-[12.5px]">
            <thead className="border-y border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11px] font-semibold uppercase tracking-wide text-[var(--dx-text-secondary)]">
              <tr>
                <th className="px-3.5 py-2.5">Event</th>
                <th className="px-3.5 py-2.5">Hall &amp; Date</th>
                <th className="px-3.5 py-2.5 text-right">Rev (ex-VAT)</th>
                <th className="px-3.5 py-2.5 text-right">Food</th>
                <th className="px-3.5 py-2.5 text-right">Decor</th>
                <th className="px-3.5 py-2.5 text-right">Staffing</th>
                <th className="px-3.5 py-2.5 text-right">Direct Cost</th>
                <th className="px-3.5 py-2.5 text-right">Contribution Margin</th>
                <th className="px-3.5 py-2.5">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--dx-border)] tabular-nums">
              {rows.map((r) => (
                <tr key={r.reservationId}>
                  <td className="px-3.5 py-2.5">
                    <Link href={`/venue/bookings/${r.reservationId}`} className="font-mono text-[11.5px] text-[var(--dx-brand)] hover:underline">
                      {r.bookingCode}
                    </Link>
                    <div className="font-medium text-[var(--dx-navy)]">{r.eventTitle}</div>
                  </td>
                  <td className="px-3.5 py-2.5 text-[var(--dx-text-secondary)]">
                    <div>{r.hallName}</div>
                    <div className="text-[11px]">{r.eventDateBs}</div>
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-medium">{fmt(r.recognizedRevenueExVatPaisa)}</td>
                  <td className="px-3.5 py-2.5 text-right">{fmt(r.foodCostPaisa)}</td>
                  <td className="px-3.5 py-2.5 text-right">{fmt(r.decorationCostPaisa)}</td>
                  <td className="px-3.5 py-2.5 text-right">{fmt(r.staffingCostPaisa)}</td>
                  <td className="px-3.5 py-2.5 text-right">{fmt(r.totalDirectCostPaisa)}</td>
                  <td className={`px-3.5 py-2.5 text-right font-semibold ${BigInt(r.contributionMarginPaisa) >= 0n ? 'text-[var(--dx-brand)]' : 'text-[var(--dx-danger)]'}`}>
                    {fmt(r.contributionMarginPaisa)} ({r.contributionMarginPct}%)
                  </td>
                  <td className="px-3.5 py-2.5">
                    {r.isPreliminary ? <Badge tone="warning">Preliminary</Badge> : <Badge tone="success">Settled</Badge>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

function Kpi({ label, value, tone }: { label: string; value: string; tone?: 'brand' }) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="text-[11.5px] text-[var(--dx-text-secondary)]">{label}</div>
        <div className={`mt-1 text-[18px] font-semibold tabular-nums ${tone === 'brand' ? 'text-[var(--dx-brand)]' : 'text-[var(--dx-navy)]'}`}>
          {value}
        </div>
      </CardContent>
    </Card>
  );
}
