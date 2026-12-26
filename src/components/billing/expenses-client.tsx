'use client';

import * as React from 'react';
import { Plus, Search, X, AlertCircle, Check } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, SelectNative } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatNpr, type NumberGrouping } from '@/lib/money';
import type { CostCategory } from '@/modules/billing/expenses';

interface ExpenseRow {
  id: string;
  categoryId: string | null;
  categoryName: string;
  costCategory: string;
  vendorName: string;
  billNumber: string | null;
  expenseDateBs: string;
  expenseDateAd: string;
  subtotalPaisa: string;
  vatPaisa: string;
  totalPaisa: string;
  paymentMethod: string | null;
  paymentStatus: 'UNPAID' | 'PARTIAL' | 'PAID';
  approvalStatus: 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED';
  notes: string | null;
}

export function ExpensesClient({
  initialRows,
  initialSummary,
  categories,
  vendors,
  branches,
  numberFormat,
  todayAd,
}: {
  initialRows: ExpenseRow[];
  initialSummary: {
    totalApprovedPaisa: string;
    totalUnpaidPaisa: string;
    pendingCount: number;
  };
  categories: Array<{ id: string; code: string; name: string }>;
  vendors: Array<{ id: string; name: string }>;
  branches: Array<{ id: string; name: string }>;
  numberFormat: NumberGrouping;
  todayAd: string;
}) {
  const [rows, setRows] = React.useState(initialRows);
  const [summary, setSummary] = React.useState(initialSummary);
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [modalOpen, setModalOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const [form, setForm] = React.useState({
    branchId: branches[0]?.id ?? '',
    categoryId: categories[0]?.id ?? '',
    costCategory: 'OVERHEAD' as CostCategory,
    vendorId: '',
    vendorName: '',
    billNumber: '',
    expenseDateAd: todayAd,
    subtotal: '',
    vat: '0',
    paymentMethod: 'CASH',
    paymentStatus: 'PAID' as 'PAID' | 'UNPAID' | 'PARTIAL',
    notes: '',
  });

  const fmt = (p: string | bigint) => formatNpr(BigInt(p), { grouping: numberFormat });

  async function refresh(nextSearch = search, nextPay = statusFilter) {
    const qs = new URLSearchParams();
    if (nextSearch.trim()) qs.set('search', nextSearch.trim());
    if (nextPay) qs.set('paymentStatus', nextPay);
    const res = await fetch(`/api/expenses?${qs.toString()}`);
    if (res.ok) {
      const json = (await res.json()) as { rows: ExpenseRow[]; summary: typeof initialSummary };
      setRows(json.rows);
      setSummary(json.summary);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          categoryId: form.categoryId || null,
          vendorId: form.vendorId || null,
          vendorName: form.vendorName || null,
          billNumber: form.billNumber || null,
          notes: form.notes || null,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Failed to record expense.');
        return;
      }
      setModalOpen(false);
      setForm((f) => ({ ...f, vendorName: '', billNumber: '', subtotal: '', vat: '0', notes: '' }));
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function markPaid(id: string) {
    const res = await fetch(`/api/expenses/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paymentStatus: 'PAID', approvalStatus: 'APPROVED' }),
    });
    if (res.ok) await refresh();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            Operating Expenses
          </h1>
          <p className="text-[13px] text-[var(--dx-text-secondary)]">
            Track rent, utilities, salaries, and direct operational costs with payment status controls.
          </p>
        </div>
        <Button onClick={() => { setError(null); setModalOpen(true); }}>
          <Plus className="h-4 w-4" /> Record expense
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card>
          <CardContent className="p-4">
            <div className="text-[12px] text-[var(--dx-text-secondary)]">Approved expenses</div>
            <div className="mt-1 text-[20px] font-semibold text-[var(--dx-navy)] tabular-nums">
              Rs. {fmt(summary.totalApprovedPaisa)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-[12px] text-[var(--dx-text-secondary)]">Unpaid / partial</div>
            <div className="mt-1 text-[20px] font-semibold text-[var(--dx-danger)] tabular-nums">
              Rs. {fmt(summary.totalUnpaidPaisa)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-[12px] text-[var(--dx-text-secondary)]">Pending approval</div>
            <div className="mt-1 text-[20px] font-semibold text-[var(--dx-navy)] tabular-nums">
              {summary.pendingCount}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dx-text-muted)]" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                void refresh(e.target.value, statusFilter);
              }}
              placeholder="Search payee, bill no or notes..."
              className="pl-8"
            />
          </div>
          <SelectNative
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              void refresh(search, e.target.value);
            }}
            className="w-40"
          >
            <option value="">All statuses</option>
            <option value="PAID">Paid</option>
            <option value="UNPAID">Unpaid</option>
            <option value="PARTIAL">Partial</option>
          </SelectNative>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          {rows.length === 0 ? (
            <div className="py-12 text-center text-[13px] text-[var(--dx-text-secondary)]">
              No expenses recorded.
            </div>
          ) : (
            <table className="w-full min-w-[800px] text-left text-[13px]">
              <thead className="border-y border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--dx-text-secondary)]">
                <tr>
                  <th className="px-4 py-2.5">Date (BS/AD)</th>
                  <th className="px-4 py-2.5">Category</th>
                  <th className="px-4 py-2.5">Vendor / Payee</th>
                  <th className="px-4 py-2.5">Method</th>
                  <th className="px-4 py-2.5 text-right">Total (NPR)</th>
                  <th className="px-4 py-2.5">Payment</th>
                  <th className="px-4 py-2.5">Approval</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dx-border)]">
                {rows.map((e) => (
                  <tr key={e.id} className="hover:bg-[var(--dx-surface-muted)]/60">
                    <td className="px-4 py-3 text-[var(--dx-text-secondary)]">
                      <div>{e.expenseDateBs}</div>
                      <div className="text-[11px]">{e.expenseDateAd}</div>
                    </td>
                    <td className="px-4 py-3 font-medium text-[var(--dx-navy)]">{e.categoryName}</td>
                    <td className="px-4 py-3">
                      <div className="text-[var(--dx-navy)]">{e.vendorName}</div>
                      {e.notes && <div className="text-[11.5px] text-[var(--dx-text-secondary)] truncate max-w-[220px]">{e.notes}</div>}
                    </td>
                    <td className="px-4 py-3 text-[var(--dx-text-secondary)]">
                      {(e.paymentMethod ?? 'CASH').replace('_', ' ')}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums font-semibold text-[var(--dx-navy)]">
                      {fmt(e.totalPaisa)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={e.paymentStatus === 'PAID' ? 'success' : e.paymentStatus === 'PARTIAL' ? 'warning' : 'danger'}>
                        {e.paymentStatus}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={e.approvalStatus === 'APPROVED' ? 'info' : e.approvalStatus === 'REJECTED' ? 'danger' : 'neutral'}>
                        {e.approvalStatus}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {e.paymentStatus !== 'PAID' && (
                        <Button size="sm" variant="outlineBrand" onClick={() => void markPaid(e.id)}>
                          <Check className="h-3.5 w-3.5" /> Mark paid
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b40]/45 p-4">
          <Card className="w-full max-w-lg shadow-xl">
            <CardHeader>
              <CardTitle>Record expense</CardTitle>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-[var(--dx-text-secondary)]">
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent>
              {error && (
                <div className="mb-3 flex items-center gap-2 rounded-[6px] border border-[var(--dx-danger-border)] bg-[var(--dx-danger-soft)] px-3 py-2 text-[12.5px] text-[var(--dx-danger)]">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
              <form onSubmit={handleSave} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="exCat">Category</Label>
                  <SelectNative
                    id="exCat"
                    value={form.categoryId}
                    onChange={(e) => setForm((f) => ({ ...f, categoryId: e.target.value }))}
                  >
                    <option value="">General</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </SelectNative>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="exType">Cost classification</Label>
                  <SelectNative
                    id="exType"
                    value={form.costCategory}
                    onChange={(e) => setForm((f) => ({ ...f, costCategory: e.target.value as CostCategory }))}
                  >
                    <option value="OVERHEAD">Overhead / Office</option>
                    <option value="UTILITIES">Utilities</option>
                    <option value="FOOD">Food supplies</option>
                    <option value="DECORATION">Decoration</option>
                    <option value="FLOWERS">Flowers</option>
                    <option value="GAS_FUEL">Gas &amp; Fuel</option>
                    <option value="SOUND_LIGHTING">Sound &amp; Lighting</option>
                    <option value="FREELANCE_WORKERS">Freelance workers</option>
                    <option value="EVENT_STAFF">Event staff</option>
                    <option value="OTHER">Other</option>
                  </SelectNative>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="exVendor">Vendor (optional)</Label>
                  <SelectNative
                    id="exVendor"
                    value={form.vendorId}
                    onChange={(e) => setForm((f) => ({ ...f, vendorId: e.target.value }))}
                  >
                    <option value="">Ad-hoc payee</option>
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>{v.name}</option>
                    ))}
                  </SelectNative>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="exPayee">Payee name</Label>
                  <Input
                    id="exPayee"
                    disabled={Boolean(form.vendorId)}
                    value={form.vendorName}
                    onChange={(e) => setForm((f) => ({ ...f, vendorName: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="exDate">Expense date *</Label>
                  <Input
                    id="exDate"
                    type="date"
                    required
                    value={form.expenseDateAd}
                    onChange={(e) => setForm((f) => ({ ...f, expenseDateAd: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="exBill">Bill / Voucher no</Label>
                  <Input
                    id="exBill"
                    value={form.billNumber}
                    onChange={(e) => setForm((f) => ({ ...f, billNumber: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="exSub">Subtotal (NPR) *</Label>
                  <Input
                    id="exSub"
                    required
                    inputMode="decimal"
                    className="text-right tabular-nums"
                    value={form.subtotal}
                    onChange={(e) => setForm((f) => ({ ...f, subtotal: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="exVat">VAT (NPR)</Label>
                  <Input
                    id="exVat"
                    inputMode="decimal"
                    className="text-right tabular-nums"
                    value={form.vat}
                    onChange={(e) => setForm((f) => ({ ...f, vat: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="exMethod">Payment method</Label>
                  <SelectNative
                    id="exMethod"
                    value={form.paymentMethod}
                    onChange={(e) => setForm((f) => ({ ...f, paymentMethod: e.target.value }))}
                  >
                    <option value="CASH">Cash</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="FONEPAY_QR">Fonepay / QR</option>
                    <option value="ESEWA">eSewa</option>
                    <option value="KHALTI">Khalti</option>
                    <option value="CHEQUE">Cheque</option>
                  </SelectNative>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="exStatus">Payment status</Label>
                  <SelectNative
                    id="exStatus"
                    value={form.paymentStatus}
                    onChange={(e) => setForm((f) => ({ ...f, paymentStatus: e.target.value as 'PAID' | 'UNPAID' | 'PARTIAL' }))}
                  >
                    <option value="PAID">Paid</option>
                    <option value="UNPAID">Unpaid</option>
                    <option value="PARTIAL">Partial</option>
                  </SelectNative>
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="exNotes">Notes</Label>
                  <Input
                    id="exNotes"
                    value={form.notes}
                    onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2 sm:col-span-2">
                  <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
                  <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save expense'}</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
