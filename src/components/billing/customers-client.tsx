'use client';

import * as React from 'react';
import Link from 'next/link';
import { Plus, Search, Download, X, Check, AlertCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, SelectNative } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatNpr, type NumberGrouping } from '@/lib/money';
import type { CustomerSummaryDto } from '@/modules/billing/customers';

export function CustomersClient({
  initialCustomers,
  numberFormat,
  canManage,
}: {
  initialCustomers: CustomerSummaryDto[];
  numberFormat: NumberGrouping;
  canManage: boolean;
}) {
  const [rows, setRows] = React.useState(initialCustomers);
  const [search, setSearch] = React.useState('');
  const [typeFilter, setTypeFilter] = React.useState('');
  const [showArchived, setShowArchived] = React.useState(false);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [form, setForm] = React.useState({
    code: '',
    name: '',
    customerType: 'INDIVIDUAL' as 'INDIVIDUAL' | 'BUSINESS',
    panVatNumber: '',
    phone: '',
    email: '',
    address: '',
    defaultPaymentTermsDays: '15',
    openingBalance: '0',
    openingBalanceDate: '',
    openingBalanceNote: '',
    notes: '',
  });

  async function refresh(opts?: { q?: string; type?: string; arch?: boolean }) {
    const q = opts?.q ?? search;
    const t = opts?.type ?? typeFilter;
    const a = opts?.arch ?? showArchived;
    const params = new URLSearchParams();
    if (q.trim()) params.set('search', q.trim());
    if (t) params.set('type', t);
    if (a) params.set('includeArchived', 'true');
    const res = await fetch(`/api/customers?${params.toString()}`);
    if (res.ok) {
      const json = (await res.json()) as { customers: CustomerSummaryDto[] };
      setRows(json.customers);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          openingBalanceDate: form.openingBalanceDate || null,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setMsg({ type: 'err', text: json.error ?? 'Could not create customer' });
        return;
      }
      setModalOpen(false);
      setForm({
        code: '',
        name: '',
        customerType: 'INDIVIDUAL',
        panVatNumber: '',
        phone: '',
        email: '',
        address: '',
        defaultPaymentTermsDays: '15',
        openingBalance: '0',
        openingBalanceDate: '',
        openingBalanceNote: '',
        notes: '',
      });
      setMsg({ type: 'ok', text: 'Customer created successfully.' });
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  const fmt = (p: string) => formatNpr(BigInt(p), { grouping: numberFormat });

  return (
    <div className="mx-auto max-w-[1320px] space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            Customers
          </h1>
          <p className="mt-0.5 text-[13px] text-[var(--dx-text-secondary)]">
            Customer profiles, live receivable balances, advances, and statements.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="md">
            <a href="/api/customers?format=csv" download="customers.csv">
              <Download className="h-4 w-4" />
              <span>Export CSV</span>
            </a>
          </Button>
          {canManage && (
            <Button onClick={() => setModalOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>New customer</span>
            </Button>
          )}
        </div>
      </div>

      {msg && (
        <div
          className={
            msg.type === 'ok'
              ? 'flex items-center gap-2 rounded-[6px] border border-[#bfe3d0] bg-[var(--dx-brand-soft)] px-3.5 py-2 text-[13px] text-[var(--dx-brand)]'
              : 'flex items-center gap-2 rounded-[6px] border border-[var(--dx-danger-border)] bg-[var(--dx-danger-soft)] px-3.5 py-2 text-[13px] text-[var(--dx-danger)]'
          }
        >
          {msg.type === 'ok' ? <Check className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
          <span>{msg.text}</span>
        </div>
      )}

      <Card>
        <CardHeader className="flex-wrap gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative min-w-[200px] max-w-sm flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[var(--dx-text-muted)]" />
              <Input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  void refresh({ q: e.target.value });
                }}
                placeholder="Search name, phone, PAN/VAT..."
                className="pl-8"
              />
            </div>
            <SelectNative
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                void refresh({ type: e.target.value });
              }}
              className="w-36"
            >
              <option value="">All types</option>
              <option value="INDIVIDUAL">Individual</option>
              <option value="BUSINESS">Business</option>
            </SelectNative>
          </div>
          <label className="inline-flex items-center gap-2 text-[12.5px] text-[var(--dx-text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => {
                setShowArchived(e.target.checked);
                void refresh({ arch: e.target.checked });
              }}
              className="h-3.5 w-3.5 accent-[var(--dx-brand)]"
            />
            Show archived
          </label>
        </CardHeader>

        {/* Mobile stacked cards */}
        <div className="sm:hidden divide-y divide-[var(--dx-border)]">
          {rows.length === 0 ? (
            <div className="px-4 py-10 text-center text-[13px] text-[var(--dx-text-secondary)]">
              No customers found.
            </div>
          ) : (
            rows.map((c) => (
              <Link
                key={c.id}
                href={`/customers/${c.id}`}
                className="block px-4 py-3 hover:bg-[var(--dx-surface-muted)]/60 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[13.5px] text-[var(--dx-navy)]">{c.name}</span>
                  <Badge tone="neutral">{c.customerType}</Badge>
                </div>
                <div className="text-[12px] text-[var(--dx-text-secondary)]">
                  {c.phone ?? c.email ?? 'No contact'} {c.panVatNumber ? `· PAN ${c.panVatNumber}` : ''}
                </div>
                <div className="flex items-center justify-between pt-1 text-[12.5px] tabular-nums">
                  <span className="text-[var(--dx-text-secondary)]">Outstanding</span>
                  <span className="font-semibold text-[var(--dx-navy)]">
                    NPR {fmt(c.outstandingBalancePaisa)}
                  </span>
                </div>
              </Link>
            ))
          )}
        </div>

        {/* Desktop / Tablet table */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--dx-text-secondary)]">
              <tr>
                <th className="px-4 py-2.5">Customer</th>
                <th className="px-4 py-2.5">Type</th>
                <th className="px-4 py-2.5">PAN / VAT</th>
                <th className="px-4 py-2.5">Phone</th>
                <th className="px-4 py-2.5 text-right">Invoiced (NPR)</th>
                <th className="px-4 py-2.5 text-right">Advances</th>
                <th className="px-4 py-2.5 text-right">Outstanding</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--dx-border)]">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-[var(--dx-text-secondary)]">
                    No customers found.
                  </td>
                </tr>
              ) : (
                rows.map((c) => (
                  <tr key={c.id} className="hover:bg-[var(--dx-surface-muted)]/60">
                    <td className="px-4 py-2.5">
                      <Link
                        href={`/customers/${c.id}`}
                        className="font-medium text-[var(--dx-brand)] hover:underline"
                      >
                        {c.name}
                      </Link>
                      {c.address && (
                        <div className="text-[11.5px] text-[var(--dx-text-secondary)]">{c.address}</div>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge tone="neutral">{c.customerType}</Badge>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[12px]">{c.panVatNumber ?? '—'}</td>
                    <td className="px-4 py-2.5 tabular-nums">{c.phone ?? '—'}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[var(--dx-navy)]">
                      {fmt(c.totalInvoicedPaisa)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[var(--dx-text-secondary)]">
                      {fmt(c.unallocatedAdvancesPaisa)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-[var(--dx-navy)]">
                      {fmt(c.outstandingBalancePaisa)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* New Customer Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b40]/45 p-4">
          <Card className="w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-xl">
            <CardHeader>
              <CardTitle>New Customer</CardTitle>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-[6px] p-1 text-[var(--dx-text-secondary)] hover:bg-[var(--dx-surface-muted)]"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreate} className="space-y-3.5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1 sm:col-span-2">
                    <Label htmlFor="custName">Customer Name *</Label>
                    <Input
                      id="custName"
                      required
                      value={form.name}
                      onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="custType">Type</Label>
                    <SelectNative
                      id="custType"
                      value={form.customerType}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          customerType: e.target.value as 'INDIVIDUAL' | 'BUSINESS',
                        }))
                      }
                    >
                      <option value="INDIVIDUAL">Individual</option>
                      <option value="BUSINESS">Business / Company</option>
                    </SelectNative>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="custPan">PAN / VAT Number</Label>
                    <Input
                      id="custPan"
                      value={form.panVatNumber}
                      onChange={(e) => setForm((f) => ({ ...f, panVatNumber: e.target.value }))}
                      className="font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="custPhone">Phone</Label>
                    <Input
                      id="custPhone"
                      value={form.phone}
                      onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="custEmail">Email</Label>
                    <Input
                      id="custEmail"
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label htmlFor="custAddr">Billing Address</Label>
                    <Input
                      id="custAddr"
                      value={form.address}
                      onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="custOpen">Opening Receivable (NPR)</Label>
                    <Input
                      id="custOpen"
                      inputMode="decimal"
                      value={form.openingBalance}
                      onChange={(e) => setForm((f) => ({ ...f, openingBalance: e.target.value }))}
                      className="tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="custOpenDate">Opening Balance Date</Label>
                    <Input
                      id="custOpenDate"
                      type="date"
                      value={form.openingBalanceDate}
                      onChange={(e) => setForm((f) => ({ ...f, openingBalanceDate: e.target.value }))}
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={busy}>
                    {busy ? 'Creating...' : 'Create customer'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
