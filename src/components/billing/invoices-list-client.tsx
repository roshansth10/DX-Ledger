'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Plus,
  Search,
  Download,
  Printer,
  FileText,
  Trash2,
  Pencil,
  Eye,
  ReceiptText,
} from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, SelectNative } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatNpr, type NumberGrouping } from '@/lib/money';
import { formatDualDate } from '@/lib/nepali-date';
import type { InvoiceListRowDto } from '@/modules/billing/invoices';

export function InvoicesListClient({
  initialRows,
  initialTotal,
  numberFormat,
  canCreate,
}: {
  initialRows: InvoiceListRowDto[];
  initialTotal: number;
  numberFormat: NumberGrouping;
  canCreate: boolean;
}) {
  const [rows, setRows] = React.useState(initialRows);
  const [total, setTotal] = React.useState(initialTotal);
  const [page, setPage] = React.useState(1);
  const [search, setSearch] = React.useState('');
  const [status, setStatus] = React.useState('');
  const [paymentStatus, setPaymentStatus] = React.useState('');
  const [dateFrom, setDateFrom] = React.useState('');
  const [dateTo, setDateTo] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const fmt = (p: string) => formatNpr(BigInt(p), { grouping: numberFormat });

  const buildQuery = (overrides?: Partial<{ q: string; st: string; ps: string; df: string; dt: string; pg: number }>) => {
    const params = new URLSearchParams();
    const q = overrides?.q ?? search;
    const st = overrides?.st ?? status;
    const ps = overrides?.ps ?? paymentStatus;
    const df = overrides?.df ?? dateFrom;
    const dt = overrides?.dt ?? dateTo;
    const pg = overrides?.pg ?? page;
    if (q.trim()) params.set('search', q.trim());
    if (st) params.set('status', st);
    if (ps) params.set('paymentStatus', ps);
    if (df) params.set('dateFrom', df);
    if (dt) params.set('dateTo', dt);
    params.set('page', String(pg));
    return params.toString();
  };

  async function refresh(overrides?: Partial<{ q: string; st: string; ps: string; df: string; dt: string; pg: number }>) {
    setBusy(true);
    try {
      const res = await fetch(`/api/invoices?${buildQuery(overrides)}`);
      if (res.ok) {
        const json = (await res.json()) as { rows: InvoiceListRowDto[]; total: number; page: number };
        setRows(json.rows);
        setTotal(json.total);
        setPage(json.page);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteDraft(id: string) {
    if (!window.confirm('Delete this draft invoice? This cannot be undone.')) return;
    const res = await fetch(`/api/invoices/${id}`, { method: 'DELETE' });
    if (res.ok) await refresh();
  }

  const docTone = (st: InvoiceListRowDto['documentStatus']) =>
    st === 'ISSUED' ? 'success' : st === 'ADJUSTED' ? 'info' : 'neutral';

  const payTone = (st: InvoiceListRowDto['paymentStatus']) =>
    st === 'PAID' ? 'success' : st === 'PARTIAL' ? 'warning' : st === 'OVERDUE' ? 'danger' : 'neutral';

  const totalPages = Math.max(1, Math.ceil(total / 25));

  return (
    <div className="mx-auto max-w-[1380px] space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            Sales &amp; Invoices
          </h1>
          <p className="mt-0.5 text-[13px] text-[var(--dx-text-secondary)]">
            Manage draft invoices, demo-issued documents, payment statuses, and PDF prints.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <a href={`/api/invoices/export?format=csv&${buildQuery()}`}>
              <Download className="h-3.5 w-3.5" /> CSV
            </a>
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href={`/api/invoices/export?format=xlsx&${buildQuery()}`}>
              <Download className="h-3.5 w-3.5" /> Excel
            </a>
          </Button>
          {canCreate && (
            <Button asChild size="md">
              <Link href="/invoices/new">
                <Plus className="h-4 w-4" />
                <span>New invoice</span>
              </Link>
            </Button>
          )}
        </div>
      </div>

      <Card>
        <CardHeader className="flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:flex-wrap">
          <div className="relative min-w-[210px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[var(--dx-text-muted)]" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                void refresh({ q: e.target.value, pg: 1 });
              }}
              placeholder="Search invoice #, customer, ref..."
              className="pl-8"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SelectNative
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                void refresh({ st: e.target.value, pg: 1 });
              }}
              className="w-36"
            >
              <option value="">All doc status</option>
              <option value="DRAFT">Draft</option>
              <option value="ISSUED">Issued</option>
              <option value="ADJUSTED">Adjusted</option>
            </SelectNative>

            <SelectNative
              value={paymentStatus}
              onChange={(e) => {
                setPaymentStatus(e.target.value);
                void refresh({ ps: e.target.value, pg: 1 });
              }}
              className="w-36"
            >
              <option value="">All pay status</option>
              <option value="UNPAID">Unpaid</option>
              <option value="PARTIAL">Partially Paid</option>
              <option value="PAID">Paid</option>
              <option value="OVERDUE">Overdue</option>
            </SelectNative>

            <Input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                void refresh({ df: e.target.value, pg: 1 });
              }}
              className="w-36"
              aria-label="Date from"
            />
            <Input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                void refresh({ dt: e.target.value, pg: 1 });
              }}
              className="w-36"
              aria-label="Date to"
            />
          </div>
        </CardHeader>

        {/* Mobile stacked cards */}
        <div className={`sm:hidden divide-y divide-[var(--dx-border)] ${busy ? 'opacity-60' : ''}`}>
          {rows.length === 0 ? (
            <div className="px-4 py-10 text-center text-[13px] text-[var(--dx-text-secondary)]">
              No invoices match your filters.
            </div>
          ) : (
            rows.map((r) => {
              const dual = formatDualDate(r.invoiceDateAd);
              return (
                <div key={r.id} className="px-4 py-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Link
                      href={r.status === 'DRAFT' ? `/invoices/${r.id}/edit` : `/invoices/${r.id}`}
                      className="font-mono text-[12.5px] font-semibold text-[var(--dx-brand)]"
                    >
                      {r.invoiceNumber ?? 'DRAFT'}
                    </Link>
                    <div className="flex items-center gap-1">
                      <Badge tone={docTone(r.documentStatus)}>{r.documentStatus}</Badge>
                      {r.paymentStatus && (
                        <Badge tone={payTone(r.paymentStatus)}>{r.paymentStatus}</Badge>
                      )}
                    </div>
                  </div>
                  <div className="text-[13px] font-medium text-[var(--dx-navy)]">{r.customerName}</div>
                  <div className="flex items-end justify-between gap-2 tabular-nums">
                    <span className="text-[11.5px] text-[var(--dx-text-secondary)]">
                      {dual.bs} ({dual.ad})
                    </span>
                    <div className="text-right">
                      <div className="text-[13px] font-semibold text-[var(--dx-navy)]">
                        NPR {fmt(r.grandTotalPaisa)}
                      </div>
                      <div className="text-[11px] text-[var(--dx-text-secondary)]">
                        Due: {fmt(r.balanceDuePaisa)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <Button asChild variant="outline" size="sm">
                      <Link href={r.status === 'DRAFT' ? `/invoices/${r.id}/edit` : `/invoices/${r.id}`}>
                        {r.status === 'DRAFT' ? 'Edit' : 'View'}
                      </Link>
                    </Button>
                    <Button asChild variant="outline" size="sm">
                      <a href={`/api/invoices/${r.id}/pdf?format=a4`} target="_blank" rel="noreferrer">
                        <Printer className="h-3.5 w-3.5" /> A4
                      </a>
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop / Tablet table */}
        <div className={`hidden sm:block overflow-x-auto ${busy ? 'opacity-60' : ''}`}>
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--dx-text-secondary)]">
              <tr>
                <th className="px-4 py-2.5">Invoice #</th>
                <th className="px-4 py-2.5">Customer</th>
                <th className="px-4 py-2.5">Date (BS / AD)</th>
                <th className="px-4 py-2.5 text-right">Total (NPR)</th>
                <th className="px-4 py-2.5 text-right">Paid</th>
                <th className="px-4 py-2.5 text-right">Outstanding</th>
                <th className="px-4 py-2.5">Doc Status</th>
                <th className="px-4 py-2.5">Payment</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--dx-border)]">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-[var(--dx-text-secondary)]">
                    No invoices match your filters.
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const dual = formatDualDate(r.invoiceDateAd);
                  return (
                    <tr key={r.id} className="hover:bg-[var(--dx-surface-muted)]/60">
                      <td className="px-4 py-2.5 font-mono text-[12px] font-medium whitespace-nowrap">
                        <Link
                          href={r.status === 'DRAFT' ? `/invoices/${r.id}/edit` : `/invoices/${r.id}`}
                          className="text-[var(--dx-brand)] hover:underline"
                        >
                          {r.invoiceNumber ?? 'DRAFT'}
                        </Link>
                      </td>
                      <td className="px-4 py-2.5 font-medium text-[var(--dx-navy)]">
                        <Link href={`/customers/${r.customerId}`} className="hover:underline">
                          {r.customerName}
                        </Link>
                      </td>
                      <td className="px-4 py-2.5 tabular-nums whitespace-nowrap">
                        <div className="text-[12.5px] text-[var(--dx-navy)]">{dual.bs}</div>
                        <div className="text-[11px] text-[var(--dx-text-secondary)]">{dual.ad}</div>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-medium text-[var(--dx-navy)] whitespace-nowrap">
                        {fmt(r.grandTotalPaisa)}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[var(--dx-text-secondary)] whitespace-nowrap">
                        {fmt(r.paidPaisa)}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-[var(--dx-navy)] whitespace-nowrap">
                        {fmt(r.balanceDuePaisa)}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge tone={docTone(r.documentStatus)}>{r.documentStatus}</Badge>
                      </td>
                      <td className="px-4 py-2.5">
                        {r.paymentStatus ? (
                          <Badge tone={payTone(r.paymentStatus)}>
                            {r.paymentStatus === 'PARTIAL' ? 'Partially Paid' : r.paymentStatus}
                          </Badge>
                        ) : (
                          <span className="text-[12px] text-[var(--dx-text-muted)]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1">
                        {r.status === 'DRAFT' ? (
                          <>
                            <Button asChild variant="ghost" size="icon" title="Edit draft">
                              <Link href={`/invoices/${r.id}/edit`}>
                                <Pencil className="h-3.5 w-3.5" />
                              </Link>
                            </Button>
                            {canCreate && (
                              <Button
                                variant="ghost"
                                size="icon"
                                title="Delete draft"
                                onClick={() => handleDeleteDraft(r.id)}
                              >
                                <Trash2 className="h-3.5 w-3.5 text-[var(--dx-danger)]" />
                              </Button>
                            )}
                          </>
                        ) : (
                          <Button asChild variant="ghost" size="icon" title="View invoice">
                            <Link href={`/invoices/${r.id}`}>
                              <Eye className="h-3.5 w-3.5" />
                            </Link>
                          </Button>
                        )}
                        <Button asChild variant="ghost" size="icon" title="Print A4 PDF">
                          <a href={`/api/invoices/${r.id}/pdf?format=a4`} target="_blank" rel="noreferrer">
                            <FileText className="h-3.5 w-3.5" />
                          </a>
                        </Button>
                        <Button asChild variant="ghost" size="icon" title="Print 80mm thermal PDF">
                          <a href={`/api/invoices/${r.id}/pdf?format=thermal80`} target="_blank" rel="noreferrer">
                            <ReceiptText className="h-3.5 w-3.5" />
                          </a>
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between border-t border-[var(--dx-border)] px-4 py-2.5 text-[12px] text-[var(--dx-text-secondary)]">
          <span>
            Showing {rows.length} of {total} invoice{total === 1 ? '' : 's'}
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1 || busy}
              onClick={() => refresh({ pg: page - 1 })}
            >
              Previous
            </Button>
            <span className="tabular-nums">
              Page {page} / {totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages || busy}
              onClick={() => refresh({ pg: page + 1 })}
            >
              Next
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
