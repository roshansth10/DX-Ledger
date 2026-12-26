'use client';

import * as React from 'react';
import { Download, FileSpreadsheet, FileText, AlertTriangle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import type { ReportSlug, ReportTableResult } from '@/modules/billing/reports';

const REPORT_GROUPS: Array<{
  heading: string;
  items: Array<{ slug: ReportSlug; label: string; prelim?: boolean }>;
}> = [
  {
    heading: 'Financial',
    items: [
      { slug: 'sales-summary', label: 'Sales Summary' },
      { slug: 'receivables-aging', label: 'Receivables Aging' },
      { slug: 'payables', label: 'Vendor Payables' },
      { slug: 'collections', label: 'Collections' },
      { slug: 'advances-deposits', label: 'Advances & Deposits' },
      { slug: 'expenses-by-category', label: 'Expenses by Category' },
      { slug: 'cash-movement', label: 'Cash Movement' },
      { slug: 'debit-notes', label: 'Debit Notes' },
    ],
  },
  {
    heading: 'Statutory (Preliminary)',
    items: [
      { slug: 'bikri-khata', label: 'Bikri Khata (Sales)', prelim: true },
      { slug: 'kharid-khata', label: 'Kharid Khata (Purchase)', prelim: true },
      { slug: 'sales-return', label: 'Sales Return / CN', prelim: true },
      { slug: 'annex-13', label: 'Annex 13 Summary', prelim: true },
      { slug: 'vat-summary', label: 'VAT Summary', prelim: true },
    ],
  },
];

export function ReportsClient({
  initialReport,
}: {
  initialReport: ReportTableResult;
}) {
  const [activeSlug, setActiveSlug] = React.useState<ReportSlug>(initialReport.slug);
  const [report, setReport] = React.useState<ReportTableResult>(initialReport);
  const [dateFrom, setDateFrom] = React.useState('');
  const [dateTo, setDateTo] = React.useState('');
  const [loading, setLoading] = React.useState(false);

  async function loadReport(slug: ReportSlug, from = dateFrom, to = dateTo) {
    setActiveSlug(slug);
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (from) qs.set('dateFrom', from);
      if (to) qs.set('dateTo', to);
      const res = await fetch(`/api/reports/${slug}?${qs.toString()}`);
      if (res.ok) {
        const json = (await res.json()) as ReportTableResult;
        setReport(json);
      }
    } finally {
      setLoading(false);
    }
  }

  function buildExportUrl(format: 'csv' | 'xlsx' | 'pdf') {
    const qs = new URLSearchParams({ format });
    if (dateFrom) qs.set('dateFrom', dateFrom);
    if (dateTo) qs.set('dateTo', dateTo);
    return `/api/reports/${activeSlug}?${qs.toString()}`;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            Financial Reports &amp; Statutory Registers
          </h1>
          <p className="text-[13px] text-[var(--dx-text-secondary)]">
            Ledger-reconciled reporting derived directly from issued documents, adjustments, payments, and bills.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href={buildExportUrl('csv')}
            download={`${activeSlug}.csv`}
            className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[var(--dx-border)] bg-[var(--dx-surface)] px-3 text-[13px] font-medium text-[var(--dx-navy)] hover:bg-[var(--dx-surface-muted)]"
          >
            <Download className="h-4 w-4" /> CSV
          </a>
          <a
            href={buildExportUrl('xlsx')}
            download={`${activeSlug}.xlsx`}
            className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[var(--dx-brand)] bg-[var(--dx-brand-soft)] px-3 text-[13px] font-medium text-[var(--dx-brand)] hover:opacity-90"
          >
            <FileSpreadsheet className="h-4 w-4" /> Excel
          </a>
          <a
            href={buildExportUrl('pdf')}
            download={`${activeSlug}.pdf`}
            className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[var(--dx-border)] bg-[var(--dx-surface)] px-3 text-[13px] font-medium text-[var(--dx-navy)] hover:bg-[var(--dx-surface-muted)]"
          >
            <FileText className="h-4 w-4" /> PDF
          </a>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[240px_1fr]">
        {/* Report Picker */}
        <Card className="h-fit">
          <CardContent className="p-3 space-y-4">
            {REPORT_GROUPS.map((g) => (
              <div key={g.heading} className="space-y-1">
                <div className="px-2 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--dx-text-muted)]">
                  {g.heading}
                </div>
                {g.items.map((item) => {
                  const active = item.slug === activeSlug;
                  return (
                    <button
                      key={item.slug}
                      type="button"
                      onClick={() => void loadReport(item.slug)}
                      className={`w-full flex items-center justify-between rounded-[6px] px-2.5 py-1.5 text-left text-[12.5px] transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--dx-brand-soft)] font-semibold text-[var(--dx-brand)]'
                          : 'text-[var(--dx-navy)] hover:bg-[var(--dx-surface-muted)]'
                      }`}
                    >
                      <span className="truncate">{item.label}</span>
                      {item.prelim && (
                        <span className="ml-1 text-[9.5px] uppercase text-[var(--dx-text-muted)]">
                          Demo
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Active Report View */}
        <div className="space-y-4 min-w-0">
          <Card>
            <CardContent className="flex flex-wrap items-end gap-3 p-4">
              <div className="space-y-1">
                <Label htmlFor="repFrom">From (AD)</Label>
                <Input
                  id="repFrom"
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="w-40"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="repTo">To (AD)</Label>
                <Input
                  id="repTo"
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="w-40"
                />
              </div>
              <Button variant="outlineBrand" onClick={() => void loadReport(activeSlug, dateFrom, dateTo)}>
                Apply filter
              </Button>
              {(dateFrom || dateTo) && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setDateFrom('');
                    setDateTo('');
                    void loadReport(activeSlug, '', '');
                  }}
                >
                  Clear
                </Button>
              )}
            </CardContent>
          </Card>

          {report.isStatutoryPreliminary && report.disclaimer && (
            <div className="flex items-start gap-2.5 rounded-[6px] border border-[var(--dx-warn-border,#f1d59d)] bg-[var(--dx-warn-soft,#fef7e6)] px-3.5 py-2.5 text-[12.5px] text-[var(--dx-warn,#9a6206)]">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{report.disclaimer}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {report.kpis.map((k) => (
              <Card key={k.label}>
                <CardContent className="p-3.5">
                  <div className="text-[11.5px] text-[var(--dx-text-secondary)]">{k.label}</div>
                  <div
                    className={`mt-1 text-[17px] font-semibold tabular-nums ${
                      k.tone === 'brand'
                        ? 'text-[var(--dx-brand)]'
                        : k.tone === 'danger'
                          ? 'text-[var(--dx-danger)]'
                          : 'text-[var(--dx-navy)]'
                    }`}
                  >
                    {k.value}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader>
              <div>
                <div className="flex items-center gap-2">
                  <CardTitle>{report.title}</CardTitle>
                  {report.isStatutoryPreliminary && (
                    <Badge tone="warning">Preliminary</Badge>
                  )}
                </div>
                <p className="mt-0.5 text-[12px] text-[var(--dx-text-secondary)]">
                  {report.description}
                </p>
              </div>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              {loading ? (
                <div className="py-12 text-center text-[13px] text-[var(--dx-text-secondary)]">
                  Loading report data...
                </div>
              ) : report.rows.length === 0 ? (
                <div className="py-12 text-center text-[13px] text-[var(--dx-text-secondary)]">
                  No matching records in the selected date range.
                </div>
              ) : (
                <table className="w-full min-w-[680px] text-left text-[12.5px]">
                  <thead className="border-y border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11px] font-semibold uppercase tracking-wide text-[var(--dx-text-secondary)]">
                    <tr>
                      {report.columns.map((c) => (
                        <th
                          key={c.key}
                          className={`px-3.5 py-2.5 ${c.align === 'right' ? 'text-right' : ''}`}
                        >
                          {c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--dx-border)] tabular-nums">
                    {report.rows.map((row, i) => (
                      <tr key={i} className="hover:bg-[var(--dx-surface-muted)]/60">
                        {report.columns.map((c) => (
                          <td
                            key={c.key}
                            className={`px-3.5 py-2.5 ${
                              c.align === 'right'
                                ? 'text-right font-medium text-[var(--dx-navy)]'
                                : 'text-[var(--dx-navy)]'
                            }`}
                          >
                            {row[c.key] ?? '—'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
