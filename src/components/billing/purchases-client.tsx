'use client';

import * as React from 'react';
import { Plus, Search, Trash2, X, AlertCircle, Banknote } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, SelectNative } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatNpr, type NumberGrouping, type TaxClass } from '@/lib/money';
import type { PurchaseListRowDto } from '@/modules/billing/purchases';

interface VendorOption {
  id: string;
  name: string;
}

interface BranchOption {
  id: string;
  name: string;
}

export function PurchasesClient({
  initialRows,
  initialSummary,
  vendors,
  branches,
  numberFormat,
  todayAd,
}: {
  initialRows: PurchaseListRowDto[];
  initialSummary: {
    totalPurchasesPaisa: string;
    totalVatPaisa: string;
    totalPaidPaisa: string;
    totalPayablePaisa: string;
  };
  vendors: VendorOption[];
  branches: BranchOption[];
  numberFormat: NumberGrouping;
  todayAd: string;
}) {
  const [rows, setRows] = React.useState(initialRows);
  const [summary, setSummary] = React.useState(initialSummary);
  const [search, setSearch] = React.useState('');
  const [createOpen, setCreateOpen] = React.useState(false);
  const [payTarget, setPayTarget] = React.useState<PurchaseListRowDto | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const [form, setForm] = React.useState({
    branchId: branches[0]?.id ?? '',
    vendorId: vendors[0]?.id ?? '',
    supplierInvoiceNo: '',
    purchaseDateAd: todayAd,
    dueDateAd: '',
    notes: '',
    lines: [
      { key: 'l1', description: '', unit: 'Unit', quantity: '1', rate: '0', taxClass: 'TAXABLE_13' as TaxClass },
    ],
  });

  const [payForm, setPayForm] = React.useState({
    amount: '',
    method: 'BANK_TRANSFER',
    paymentDateAd: todayAd,
    referenceNo: '',
    notes: '',
  });

  const fmt = (p: string | bigint) => formatNpr(BigInt(p), { grouping: numberFormat });

  async function refresh(nextSearch = search) {
    const qs = new URLSearchParams();
    if (nextSearch.trim()) qs.set('search', nextSearch.trim());
    const res = await fetch(`/api/purchases?${qs.toString()}`);
    if (res.ok) {
      const json = (await res.json()) as {
        rows: PurchaseListRowDto[];
        summary: typeof initialSummary;
      };
      setRows(json.rows);
      setSummary(json.summary);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/purchases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branchId: form.branchId,
          vendorId: form.vendorId,
          supplierInvoiceNo: form.supplierInvoiceNo,
          purchaseDateAd: form.purchaseDateAd,
          dueDateAd: form.dueDateAd || null,
          notes: form.notes || null,
          lines: form.lines.map((l) => ({
            description: l.description,
            unit: l.unit,
            quantity: l.quantity,
            rate: l.rate,
            taxClass: l.taxClass,
          })),
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Failed to record purchase bill.');
        return;
      }
      setCreateOpen(false);
      setForm((f) => ({
        ...f,
        supplierInvoiceNo: '',
        notes: '',
        lines: [{ key: `l-${Date.now()}`, description: '', unit: 'Unit', quantity: '1', rate: '0', taxClass: 'TAXABLE_13' }],
      }));
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  function openPay(p: PurchaseListRowDto) {
    setPayTarget(p);
    setError(null);
    const out = BigInt(p.outstandingPaisa);
    const npr = (out / 100n).toString();
    const rem = (out % 100n).toString().padStart(2, '0');
    setPayForm({
      amount: rem === '00' ? npr : `${npr}.${rem}`,
      method: 'BANK_TRANSFER',
      paymentDateAd: todayAd,
      referenceNo: '',
      notes: '',
    });
  }

  async function handlePay(e: React.FormEvent) {
    e.preventDefault();
    if (!payTarget) return;
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/purchases/${payTarget.id}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branchId: branches[0]?.id ?? '',
          vendorId: payTarget.vendorId,
          ...payForm,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Failed to record vendor payment.');
        return;
      }
      setPayTarget(null);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            Purchases &amp; Supplier Bills
          </h1>
          <p className="text-[13px] text-[var(--dx-text-secondary)]">
            Record supplier invoices separately from operating expenses to avoid double counting.
          </p>
        </div>
        <Button onClick={() => { setError(null); setCreateOpen(true); }} disabled={vendors.length === 0}>
          <Plus className="h-4 w-4" /> Record purchase bill
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi title="Total purchases" value={`Rs. ${fmt(summary.totalPurchasesPaisa)}`} />
        <Kpi title="Input VAT (13%)" value={`Rs. ${fmt(summary.totalVatPaisa)}`} />
        <Kpi title="Paid to vendors" value={`Rs. ${fmt(summary.totalPaidPaisa)}`} />
        <Kpi title="Outstanding payable" value={`Rs. ${fmt(summary.totalPayablePaisa)}`} danger />
      </div>

      <Card>
        <CardHeader>
          <div className="relative flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dx-text-muted)]" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                void refresh(e.target.value);
              }}
              placeholder="Search bill no or vendor..."
              className="pl-8"
            />
          </div>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          {rows.length === 0 ? (
            <div className="py-12 text-center text-[13px] text-[var(--dx-text-secondary)]">
              No supplier bills recorded yet.
            </div>
          ) : (
            <table className="w-full min-w-[820px] text-left text-[13px]">
              <thead className="border-y border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--dx-text-secondary)]">
                <tr>
                  <th className="px-4 py-2.5">Bill No</th>
                  <th className="px-4 py-2.5">Vendor</th>
                  <th className="px-4 py-2.5">Date (BS/AD)</th>
                  <th className="px-4 py-2.5 text-right">Taxable</th>
                  <th className="px-4 py-2.5 text-right">VAT</th>
                  <th className="px-4 py-2.5 text-right">Total (NPR)</th>
                  <th className="px-4 py-2.5 text-right">Payable</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dx-border)]">
                {rows.map((p) => (
                  <tr key={p.id} className="hover:bg-[var(--dx-surface-muted)]/60">
                    <td className="px-4 py-3 font-mono font-medium text-[var(--dx-navy)]">
                      {p.supplierInvoiceNo}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-[var(--dx-navy)]">{p.vendorName}</div>
                      {p.vendorPan && (
                        <div className="text-[11px] font-mono text-[var(--dx-text-secondary)]">
                          PAN: {p.vendorPan}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-[var(--dx-text-secondary)]">
                      <div>{p.purchaseDateBs}</div>
                      <div className="text-[11px]">{p.purchaseDateAd}</div>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{fmt(p.taxablePaisa)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{fmt(p.vatPaisa)}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-semibold text-[var(--dx-navy)]">
                      {fmt(p.totalPaisa)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-[var(--dx-danger)]">
                      {fmt(p.outstandingPaisa)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          p.paymentStatus === 'PAID'
                            ? 'success'
                            : p.paymentStatus === 'PARTIAL'
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {p.paymentStatus}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {p.paymentStatus !== 'PAID' && (
                        <Button size="sm" variant="outlineBrand" onClick={() => openPay(p)}>
                          <Banknote className="h-3.5 w-3.5" /> Pay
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

      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b40]/45 p-4">
          <Card className="w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-xl">
            <CardHeader>
              <CardTitle>Record supplier purchase bill</CardTitle>
              <button type="button" onClick={() => setCreateOpen(false)} className="p-1 text-[var(--dx-text-secondary)]">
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
              <form onSubmit={handleCreate} className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="pVendor">Vendor *</Label>
                    <SelectNative
                      id="pVendor"
                      required
                      value={form.vendorId}
                      onChange={(e) => setForm((f) => ({ ...f, vendorId: e.target.value }))}
                    >
                      {vendors.map((v) => (
                        <option key={v.id} value={v.id}>{v.name}</option>
                      ))}
                    </SelectNative>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="pBillNo">Supplier invoice no *</Label>
                    <Input
                      id="pBillNo"
                      required
                      value={form.supplierInvoiceNo}
                      onChange={(e) => setForm((f) => ({ ...f, supplierInvoiceNo: e.target.value }))}
                      placeholder="SUP-2083-101"
                      className="font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="pDate">Purchase date *</Label>
                    <Input
                      id="pDate"
                      type="date"
                      required
                      value={form.purchaseDateAd}
                      onChange={(e) => setForm((f) => ({ ...f, purchaseDateAd: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="pDue">Due date</Label>
                    <Input
                      id="pDue"
                      type="date"
                      value={form.dueDateAd}
                      onChange={(e) => setForm((f) => ({ ...f, dueDateAd: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>Line items</Label>
                  {form.lines.map((line, idx) => (
                    <div key={line.key} className="grid grid-cols-[1fr_64px_92px_104px_28px] gap-2 items-center">
                      <Input
                        required
                        placeholder="Item description"
                        value={line.description}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            lines: f.lines.map((l, i) => (i === idx ? { ...l, description: e.target.value } : l)),
                          }))
                        }
                      />
                      <Input
                        required
                        placeholder="Qty"
                        value={line.quantity}
                        className="text-right tabular-nums"
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            lines: f.lines.map((l, i) => (i === idx ? { ...l, quantity: e.target.value } : l)),
                          }))
                        }
                      />
                      <Input
                        required
                        placeholder="Rate"
                        value={line.rate}
                        className="text-right tabular-nums"
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            lines: f.lines.map((l, i) => (i === idx ? { ...l, rate: e.target.value } : l)),
                          }))
                        }
                      />
                      <SelectNative
                        value={line.taxClass}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            lines: f.lines.map((l, i) =>
                              i === idx ? { ...l, taxClass: e.target.value as TaxClass } : l,
                            ),
                          }))
                        }
                      >
                        <option value="TAXABLE_13">13% VAT</option>
                        <option value="EXEMPT">Exempt</option>
                        <option value="NON_VAT">Non-VAT</option>
                      </SelectNative>
                      <button
                        type="button"
                        disabled={form.lines.length <= 1}
                        onClick={() =>
                          setForm((f) => ({ ...f, lines: f.lines.filter((_, i) => i !== idx) }))
                        }
                        className="text-[var(--dx-text-muted)] hover:text-[var(--dx-danger)] disabled:opacity-30"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        lines: [
                          ...f.lines,
                          {
                            key: `l-${Date.now()}`,
                            description: '',
                            unit: 'Unit',
                            quantity: '1',
                            rate: '0',
                            taxClass: 'TAXABLE_13',
                          },
                        ],
                      }))
                    }
                    className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--dx-brand)] hover:underline"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add item
                  </button>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
                  <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save purchase bill'}</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {payTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b40]/45 p-4">
          <Card className="w-full max-w-md shadow-xl">
            <CardHeader>
              <CardTitle>Pay {payTarget.supplierInvoiceNo}</CardTitle>
              <button type="button" onClick={() => setPayTarget(null)} className="p-1 text-[var(--dx-text-secondary)]">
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
              <form onSubmit={handlePay} className="space-y-3">
                <div className="rounded-[6px] bg-[var(--dx-surface-muted)] px-3 py-2 text-[12.5px]">
                  Vendor: <strong>{payTarget.vendorName}</strong> · Remaining payable:{' '}
                  <strong className="tabular-nums">Rs. {fmt(payTarget.outstandingPaisa)}</strong>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="vpAmt">Amount (NPR) *</Label>
                  <Input
                    id="vpAmt"
                    required
                    value={payForm.amount}
                    onChange={(e) => setPayForm((f) => ({ ...f, amount: e.target.value }))}
                    className="text-right tabular-nums"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="vpMethod">Method</Label>
                    <SelectNative
                      id="vpMethod"
                      value={payForm.method}
                      onChange={(e) => setPayForm((f) => ({ ...f, method: e.target.value }))}
                    >
                      <option value="BANK_TRANSFER">Bank Transfer</option>
                      <option value="CASH">Cash</option>
                      <option value="FONEPAY_QR">Fonepay / QR</option>
                      <option value="ESEWA">eSewa</option>
                      <option value="KHALTI">Khalti</option>
                      <option value="CHEQUE">Cheque</option>
                    </SelectNative>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="vpDate">Date</Label>
                    <Input
                      id="vpDate"
                      type="date"
                      required
                      value={payForm.paymentDateAd}
                      onChange={(e) => setPayForm((f) => ({ ...f, paymentDateAd: e.target.value }))}
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="vpRef">Reference no</Label>
                  <Input
                    id="vpRef"
                    value={payForm.referenceNo}
                    onChange={(e) => setPayForm((f) => ({ ...f, referenceNo: e.target.value }))}
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setPayTarget(null)}>Cancel</Button>
                  <Button type="submit" disabled={busy}>{busy ? 'Recording...' : 'Record payment'}</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

function Kpi({ title, value, danger }: { title: string; value: string; danger?: boolean }) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="text-[12px] text-[var(--dx-text-secondary)]">{title}</div>
        <div className={`mt-1 text-[18px] font-semibold tabular-nums ${danger ? 'text-[var(--dx-danger)]' : 'text-[var(--dx-navy)]'}`}>
          {value}
        </div>
      </CardContent>
    </Card>
  );
}
