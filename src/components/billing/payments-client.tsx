'use client';

import * as React from 'react';
import {
  Plus,
  Search,
  Printer,
  RotateCcw,
  Check,
  AlertCircle,
  X,
  Link2,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, SelectNative } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatNpr, type NumberGrouping } from '@/lib/money';
import { formatDualDate } from '@/lib/nepali-date';
import type { PaymentLedgerType, PaymentListRowDto, PaymentMethod } from '@/modules/billing/payments';

interface OpenInvoiceOpt {
  id: string;
  invoiceNumber: string | null;
  customerId: string;
  balanceDuePaisa: string;
}

export function PaymentsClient({
  initialData,
  customers,
  branches,
  openInvoices,
  todayAd,
  numberFormat,
  canRecord,
  canReverse,
}: {
  initialData: {
    rows: PaymentListRowDto[];
    summary: {
      collectedPaisa: string;
      unallocatedAdvancesPaisa: string;
      securityDepositsPaisa: string;
      refundsPaisa: string;
      reversedCount: number;
    };
  };
  customers: Array<{ id: string; name: string }>;
  branches: Array<{ id: string; name: string; isDefault: boolean }>;
  openInvoices: OpenInvoiceOpt[];
  todayAd: string;
  numberFormat: NumberGrouping;
  canRecord: boolean;
  canReverse: boolean;
}) {
  const [data, setData] = React.useState(initialData);
  const [search, setSearch] = React.useState('');
  const [ledgerFilter, setLedgerFilter] = React.useState('');
  const [modalOpen, setModalOpen] = React.useState(false);
  const [allocTarget, setAllocTarget] = React.useState<PaymentListRowDto | null>(null);
  const [allocInvoiceId, setAllocInvoiceId] = React.useState('');
  const [allocAmount, setAllocAmount] = React.useState('');
  const [msg, setMsg] = React.useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = React.useState(false);

  const defaultBranch = branches.find((b) => b.isDefault) ?? branches[0];
  const [form, setForm] = React.useState({
    customerId: customers[0]?.id ?? '',
    branchId: defaultBranch?.id ?? '',
    ledgerType: 'RECEIVABLE_PAYMENT' as PaymentLedgerType,
    method: 'BANK_TRANSFER' as PaymentMethod,
    otherMethodLabel: '',
    amount: '',
    paymentDateAd: todayAd,
    referenceNo: '',
    bankName: '',
    chequeNo: '',
    chequeDate: '',
    taxAlreadyAccounted: false,
    taxBase: '',
    taxVat: '',
    allocateInvoiceId: '',
    notes: '',
  });

  const fmt = (p: string) => formatNpr(BigInt(p), { grouping: numberFormat });

  async function refresh(q = search, lt = ledgerFilter) {
    const params = new URLSearchParams();
    if (q.trim()) params.set('search', q.trim());
    if (lt) params.set('ledgerType', lt);
    const res = await fetch(`/api/payments?${params.toString()}`);
    if (res.ok) setData(await res.json());
  }

  async function handleRecord(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const idemKey = `pay-${crypto.randomUUID()}`;
      const allocations =
        form.allocateInvoiceId &&
        (form.ledgerType === 'RECEIVABLE_PAYMENT' || form.ledgerType === 'CUSTOMER_ADVANCE')
          ? [{ invoiceId: form.allocateInvoiceId, amount: form.amount }]
          : undefined;
      const res = await fetch('/api/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idemKey },
        body: JSON.stringify({
          customerId: form.customerId,
          branchId: form.branchId,
          ledgerType: form.ledgerType,
          method: form.method,
          otherMethodLabel: form.otherMethodLabel || null,
          amount: form.amount,
          paymentDateAd: form.paymentDateAd,
          referenceNo: form.referenceNo || null,
          bankName: form.bankName || null,
          chequeNo: form.chequeNo || null,
          chequeDate: form.chequeDate || null,
          taxAlreadyAccounted: form.taxAlreadyAccounted,
          taxBase: form.taxBase || undefined,
          taxVat: form.taxVat || undefined,
          notes: form.notes || null,
          idempotencyKey: idemKey,
          allocations,
        }),
      });
      const json = (await res.json()) as { receiptNumber?: string; error?: string };
      if (!res.ok) {
        setMsg({ type: 'err', text: json.error ?? 'Failed to record payment' });
        return;
      }
      setModalOpen(false);
      setForm((f) => ({ ...f, amount: '', referenceNo: '', allocateInvoiceId: '', notes: '' }));
      setMsg({ type: 'ok', text: `Recorded receipt ${json.receiptNumber}.` });
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleAllocate(e: React.FormEvent) {
    e.preventDefault();
    if (!allocTarget || !allocInvoiceId || !allocAmount) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/payments/${allocTarget.id}/allocate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allocations: [{ invoiceId: allocInvoiceId, amount: allocAmount }] }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setMsg({ type: 'err', text: json.error ?? 'Allocation failed' });
        return;
      }
      setAllocTarget(null);
      setAllocInvoiceId('');
      setAllocAmount('');
      setMsg({ type: 'ok', text: 'Payment allocated successfully.' });
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleReverse(id: string) {
    const reason = window.prompt('Enter mandatory reason for reversing this payment:');
    if (!reason || reason.trim().length < 3) return;
    const res = await fetch(`/api/payments/${id}/reverse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: reason.trim() }),
    });
    if (res.ok) {
      setMsg({ type: 'ok', text: 'Payment and its allocations have been reversed.' });
      await refresh();
    }
  }

  async function handleCheque(id: string, status: 'CLEARED' | 'BOUNCED') {
    const reason = status === 'BOUNCED' ? window.prompt('Reason for bounced cheque:') ?? 'Cheque bounced' : undefined;
    const res = await fetch(`/api/payments/${id}/cheque`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, reason }),
    });
    if (res.ok) await refresh();
  }

  const customerOpenInvs = openInvoices.filter((i) => i.customerId === form.customerId);
  const targetOpenInvs = allocTarget
    ? openInvoices.filter((i) => i.customerId === allocTarget.customerId)
    : [];

  return (
    <div className="mx-auto max-w-[1380px] space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            Payments &amp; Receipts
          </h1>
          <p className="mt-0.5 text-[13px] text-[var(--dx-text-secondary)]">
            Recorded transactions across receivable payments, advances, and refundable deposits (not live payment gateways).
          </p>
        </div>
        {canRecord && (
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" /> Record payment
          </Button>
        )}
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

      {/* Separated Ledger KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Collected (Sales + Advances)" value={fmt(data.summary.collectedPaisa)} green />
        <KpiCard label="Unallocated Advances" value={fmt(data.summary.unallocatedAdvancesPaisa)} />
        <KpiCard label="Refundable Deposits (Liability)" value={fmt(data.summary.securityDepositsPaisa)} />
        <KpiCard label="Refunds Issued" value={fmt(data.summary.refundsPaisa)} />
      </div>

      <Card>
        <CardHeader className="flex-wrap gap-3">
          <div className="relative min-w-[200px] max-w-sm flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[var(--dx-text-muted)]" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                void refresh(e.target.value, ledgerFilter);
              }}
              placeholder="Search receipt #, customer, cheque..."
              className="pl-8"
            />
          </div>
          <SelectNative
            value={ledgerFilter}
            onChange={(e) => {
              setLedgerFilter(e.target.value);
              void refresh(search, e.target.value);
            }}
            className="w-48"
          >
            <option value="">All ledgers</option>
            <option value="RECEIVABLE_PAYMENT">Receivable Payment</option>
            <option value="CUSTOMER_ADVANCE">Customer Advance</option>
            <option value="SECURITY_DEPOSIT">Security Deposit</option>
            <option value="REFUND">Refund</option>
          </SelectNative>
        </CardHeader>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase text-[var(--dx-text-secondary)]">
              <tr>
                <th className="px-4 py-2.5">Receipt #</th>
                <th className="px-4 py-2.5">Customer</th>
                <th className="px-4 py-2.5">Ledger</th>
                <th className="px-4 py-2.5">Method</th>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5 text-right">Amount</th>
                <th className="px-4 py-2.5 text-right">Unallocated</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--dx-border)]">
              {data.rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-[var(--dx-text-secondary)]">
                    No payments recorded.
                  </td>
                </tr>
              ) : (
                data.rows.map((p) => {
                  const dual = formatDualDate(p.paymentDateAd);
                  return (
                    <tr key={p.id} className={p.reversedAt ? 'opacity-60 line-through' : 'hover:bg-[var(--dx-surface-muted)]/60'}>
                      <td className="px-4 py-2.5 font-mono text-[12px] font-medium text-[var(--dx-brand)] whitespace-nowrap">
                        {p.receiptNumber}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-[var(--dx-navy)]">{p.customerName}</td>
                      <td className="px-4 py-2.5">
                        <Badge
                          tone={
                            p.reversedAt
                              ? 'danger'
                              : p.ledgerType === 'SECURITY_DEPOSIT'
                                ? 'info'
                                : p.ledgerType === 'CUSTOMER_ADVANCE'
                                  ? 'warning'
                                  : 'neutral'
                          }
                        >
                          {p.reversedAt ? 'REVERSED' : p.ledgerType.replaceAll('_', ' ')}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <div>{p.method.replaceAll('_', ' ')}</div>
                        {p.chequeStatus && (
                          <Badge tone={p.chequeStatus === 'CLEARED' ? 'success' : p.chequeStatus === 'BOUNCED' ? 'danger' : 'warning'}>
                            Cheque {p.chequeStatus}
                          </Badge>
                        )}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums whitespace-nowrap">
                        <div>{dual.bs}</div>
                        <div className="text-[11px] text-[var(--dx-text-secondary)]">{dual.ad}</div>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-medium">{fmt(p.amountPaisa)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-[var(--dx-navy)]">
                        {fmt(p.unallocatedPaisa)}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1">
                        {BigInt(p.unallocatedPaisa) > 0n && canRecord && (
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Allocate to invoice"
                            onClick={() => {
                              setAllocTarget(p);
                              setAllocAmount((BigInt(p.unallocatedPaisa) / 100n).toString());
                            }}
                          >
                            <Link2 className="h-3.5 w-3.5 text-[var(--dx-brand)]" />
                          </Button>
                        )}
                        {p.method === 'CHEQUE' && p.chequeStatus === 'PENDING' && canReverse && (
                          <>
                            <Button variant="outline" size="sm" onClick={() => handleCheque(p.id, 'CLEARED')}>
                              Clear
                            </Button>
                            <Button variant="outline" size="sm" onClick={() => handleCheque(p.id, 'BOUNCED')}>
                              Bounce
                            </Button>
                          </>
                        )}
                        <Button asChild variant="ghost" size="icon" title="Print Receipt PDF">
                          <a href={`/api/payments/${p.id}/pdf`} target="_blank" rel="noreferrer">
                            <Printer className="h-3.5 w-3.5" />
                          </a>
                        </Button>
                        {!p.reversedAt && canReverse && (
                          <Button variant="ghost" size="icon" title="Reverse payment" onClick={() => handleReverse(p.id)}>
                            <RotateCcw className="h-3.5 w-3.5 text-[var(--dx-danger)]" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Record Payment Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b40]/45 p-4">
          <Card className="w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-xl">
            <CardHeader>
              <CardTitle>Record Payment / Advance / Deposit</CardTitle>
              <button type="button" onClick={() => setModalOpen(false)} className="rounded p-1 hover:bg-[var(--dx-surface-muted)]">
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleRecord} className="space-y-3.5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1 sm:col-span-2">
                    <Label htmlFor="pCust">Customer *</Label>
                    <SelectNative id="pCust" required value={form.customerId} onChange={(e) => setForm((f) => ({ ...f, customerId: e.target.value, allocateInvoiceId: '' }))}>
                      {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </SelectNative>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="pLedger">Ledger Classification *</Label>
                    <SelectNative id="pLedger" value={form.ledgerType} onChange={(e) => setForm((f) => ({ ...f, ledgerType: e.target.value as PaymentLedgerType }))}>
                      <option value="RECEIVABLE_PAYMENT">Receivable Payment</option>
                      <option value="CUSTOMER_ADVANCE">Customer Advance</option>
                      <option value="SECURITY_DEPOSIT">Refundable Security Deposit</option>
                      <option value="REFUND">Refund</option>
                    </SelectNative>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="pMethod">Method *</Label>
                    <SelectNative id="pMethod" value={form.method} onChange={(e) => setForm((f) => ({ ...f, method: e.target.value as PaymentMethod }))}>
                      <option value="CASH">Cash</option>
                      <option value="BANK_TRANSFER">Bank Transfer</option>
                      <option value="FONEPAY_QR">Fonepay / QR</option>
                      <option value="ESEWA">eSewa</option>
                      <option value="KHALTI">Khalti</option>
                      <option value="CARD">Card</option>
                      <option value="CHEQUE">Cheque</option>
                      <option value="OTHER">Other</option>
                    </SelectNative>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="pAmt">Amount (NPR) *</Label>
                    <Input id="pAmt" required inputMode="decimal" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} className="tabular-nums" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="pDate">Payment Date *</Label>
                    <Input id="pDate" type="date" required value={form.paymentDateAd} onChange={(e) => setForm((f) => ({ ...f, paymentDateAd: e.target.value }))} />
                  </div>
                  {form.method === 'CHEQUE' && (
                    <>
                      <div className="space-y-1"><Label>Cheque #</Label><Input value={form.chequeNo} onChange={(e) => setForm((f) => ({ ...f, chequeNo: e.target.value }))} /></div>
                      <div className="space-y-1"><Label>Bank Name</Label><Input value={form.bankName} onChange={(e) => setForm((f) => ({ ...f, bankName: e.target.value }))} /></div>
                    </>
                  )}
                  {(form.ledgerType === 'RECEIVABLE_PAYMENT' || form.ledgerType === 'CUSTOMER_ADVANCE') && customerOpenInvs.length > 0 && (
                    <div className="space-y-1 sm:col-span-2">
                      <Label htmlFor="pAllocInv">Allocate to Invoice (optional)</Label>
                      <SelectNative id="pAllocInv" value={form.allocateInvoiceId} onChange={(e) => setForm((f) => ({ ...f, allocateInvoiceId: e.target.value }))}>
                        <option value="">Keep unallocated</option>
                        {customerOpenInvs.map((inv) => (
                          <option key={inv.id} value={inv.id}>
                            {inv.invoiceNumber} — Balance NPR {fmt(inv.balanceDuePaisa)}
                          </option>
                        ))}
                      </SelectNative>
                    </div>
                  )}
                  {form.ledgerType === 'CUSTOMER_ADVANCE' && (
                    <div className="sm:col-span-2 rounded-[6px] border border-[var(--dx-border)] bg-[var(--dx-surface-muted)] p-2.5 space-y-2">
                      <label className="inline-flex items-center gap-2 text-[12px] font-medium cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.taxAlreadyAccounted}
                          onChange={(e) => setForm((f) => ({ ...f, taxAlreadyAccounted: e.target.checked }))}
                          className="accent-[var(--dx-brand)]"
                        />
                        VAT already accounted on this advance (prevent double taxation)
                      </label>
                      {form.taxAlreadyAccounted && (
                        <div className="grid grid-cols-2 gap-2">
                          <Input placeholder="Taxable base (NPR)" value={form.taxBase} onChange={(e) => setForm((f) => ({ ...f, taxBase: e.target.value }))} className="tabular-nums h-8" />
                          <Input placeholder="VAT amount (NPR)" value={form.taxVat} onChange={(e) => setForm((f) => ({ ...f, taxVat: e.target.value }))} className="tabular-nums h-8" />
                        </div>
                      )}
                    </div>
                  )}
                  <div className="space-y-1 sm:col-span-2">
                    <Label htmlFor="pRef">Reference / Notes</Label>
                    <Input id="pRef" value={form.referenceNo} onChange={(e) => setForm((f) => ({ ...f, referenceNo: e.target.value }))} placeholder="Bank txn ref / remarks" />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
                  <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save receipt'}</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Allocate Existing Payment Modal */}
      {allocTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b40]/45 p-4">
          <Card className="w-full max-w-md shadow-xl">
            <CardHeader>
              <CardTitle>Allocate {allocTarget.receiptNumber}</CardTitle>
              <button type="button" onClick={() => setAllocTarget(null)} className="rounded p-1 hover:bg-[var(--dx-surface-muted)]">
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAllocate} className="space-y-3">
                <p className="text-[12.5px] text-[var(--dx-text-secondary)]">
                  Available unallocated: <strong>NPR {fmt(allocTarget.unallocatedPaisa)}</strong>
                </p>
                <div className="space-y-1">
                  <Label>Select Issued Invoice *</Label>
                  <SelectNative required value={allocInvoiceId} onChange={(e) => setAllocInvoiceId(e.target.value)}>
                    <option value="">Choose invoice...</option>
                    {targetOpenInvs.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoiceNumber} — Balance NPR {fmt(inv.balanceDuePaisa)}
                      </option>
                    ))}
                  </SelectNative>
                </div>
                <div className="space-y-1">
                  <Label>Amount to Allocate (NPR) *</Label>
                  <Input required inputMode="decimal" value={allocAmount} onChange={(e) => setAllocAmount(e.target.value)} className="tabular-nums" />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setAllocTarget(null)}>Cancel</Button>
                  <Button type="submit" disabled={busy}>{busy ? 'Allocating...' : 'Apply allocation'}</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

function KpiCard({ label, value, green }: { label: string; value: string; green?: boolean }) {
  return (
    <Card className={green ? 'border-[#bfe3d0] bg-[var(--dx-brand-soft)]/50' : ''}>
      <CardContent className="p-3.5">
        <div className="text-[11.5px] text-[var(--dx-text-secondary)]">{label}</div>
        <div className={`mt-1 text-[18px] font-semibold tabular-nums ${green ? 'text-[var(--dx-brand)]' : 'text-[var(--dx-navy)]'}`}>
          NPR {value}
        </div>
      </CardContent>
    </Card>
  );
}
