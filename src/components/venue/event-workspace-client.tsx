'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, AlertCircle, Check, CalendarClock, XCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, SelectNative } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatNpr, type NumberGrouping } from '@/lib/money';

type TabKey =
  | 'overview'
  | 'schedule'
  | 'customer'
  | 'menu'
  | 'payments'
  | 'beos'
  | 'team'
  | 'expenses'
  | 'documents'
  | 'history';

export function EventWorkspaceClient({
  detail,
  numberFormat,
  canManage,
  todayAd,
}: {
  detail: {
    booking: Record<string, unknown>;
    canViewFinancials: boolean;
    milestones?: Array<{ id: string; title: string; amountPaisa: string; dueDateBs: string | null }>;
    payments?: Array<{ id: string; receiptNumber: string; ledgerType: string; method: string; amountPaisa: string; paymentDateBs: string; reversedAt: string | null }>;
    invoices?: Array<{ id: string; invoiceNumber: string | null; status: string; invoiceDateBs: string; grandTotalPaisa: string }>;
    history: Array<{ id: string; action: string; fromStatus: string | null; toStatus: string | null; reason: string | null; createdAt: string }>;
  };
  numberFormat: NumberGrouping;
  canManage: boolean;
  todayAd: string;
}) {
  const router = useRouter();
  const b = detail.booking;
  const showFin = detail.canViewFinancials;

  const tabs: Array<{ key: TabKey; label: string; finOnly?: boolean }> = [
    { key: 'overview', label: 'Overview' },
    { key: 'schedule', label: 'Schedule' },
    { key: 'customer', label: 'Customer', finOnly: true },
    { key: 'menu', label: 'Menu & Packages' },
    { key: 'payments', label: 'Payments', finOnly: true },
    { key: 'beos', label: 'Event Orders' },
    { key: 'team', label: 'Team & Ops' },
    { key: 'expenses', label: 'Expenses', finOnly: true },
    { key: 'documents', label: 'Documents', finOnly: true },
    { key: 'history', label: 'Activity History' },
  ];
  const visibleTabs = tabs.filter((t) => !t.finOnly || showFin);

  const [tab, setTab] = React.useState<TabKey>('overview');
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [cancelReason, setCancelReason] = React.useState('');
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [reschedOpen, setReschedOpen] = React.useState(false);
  const [reschedForm, setReschedForm] = React.useState({
    eventDateAd: String(b.eventDateAd ?? todayAd),
    shiftType: String(b.shiftType ?? 'EVENING'),
    reason: '',
  });
  const [payOpen, setPayOpen] = React.useState(false);
  const [payForm, setPayForm] = React.useState({
    ledgerType: 'CUSTOMER_ADVANCE',
    method: 'BANK_TRANSFER',
    amount: '',
    paymentDateAd: todayAd,
    referenceNo: '',
  });

  const fmt = (p: unknown) => formatNpr(BigInt(String(p ?? '0')), { grouping: numberFormat });

  async function doStatus(nextStatus: string, reason?: string) {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/venue/bookings/${String(b.id)}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus, reason }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Failed to update status.');
        return;
      }
      setCancelOpen(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function doReschedule(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/venue/bookings/${String(b.id)}/reschedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reschedForm),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Conflict while rescheduling.');
        return;
      }
      setReschedOpen(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function doRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!b.customerId) {
      setError('Attach a customer before recording payment.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: String(b.customerId),
          branchId: String(b.branchId),
          reservationId: String(b.id),
          ledgerType: payForm.ledgerType,
          method: payForm.method,
          amount: payForm.amount,
          paymentDateAd: payForm.paymentDateAd,
          referenceNo: payForm.referenceNo || null,
          idempotencyKey: `bk-pay-${String(b.id)}-${crypto.randomUUID()}`,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Payment recording failed.');
        return;
      }
      setPayOpen(false);
      setPayForm((f) => ({ ...f, amount: '', referenceNo: '' }));
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const status = String(b.status ?? '');

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link href="/venue/bookings" className="inline-flex items-center gap-1 text-[12px] text-[var(--dx-text-secondary)] hover:text-[var(--dx-brand)] mb-1">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Bookings
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
              {String(b.eventTitle)}
            </h1>
            <Badge tone={status === 'CONFIRMED' ? 'success' : status === 'TENTATIVE_HOLD' ? 'warning' : status === 'CANCELLED' ? 'danger' : 'neutral'}>
              {status.replaceAll('_', ' ')}
            </Badge>
          </div>
          <p className="text-[12.5px] font-mono text-[var(--dx-text-secondary)]">
            {String(b.bookingCode)} · {String(b.eventDateBs)} BS ({String(b.eventDateAd)}) · {String(b.shiftType)}
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            {status === 'TENTATIVE_HOLD' && (
              <Button onClick={() => void doStatus('CONFIRMED')} disabled={busy}>
                <Check className="h-4 w-4" /> Confirm
              </Button>
            )}
            {['CONFIRMED', 'TENTATIVE_HOLD'].includes(status) && (
              <Button variant="outline" onClick={() => setReschedOpen(true)}>
                <CalendarClock className="h-4 w-4" /> Reschedule
              </Button>
            )}
            {showFin && status !== 'CANCELLED' && (
              <Button variant="outlineBrand" onClick={() => setPayOpen(true)}>
                Record advance
              </Button>
            )}
            {!['CANCELLED', 'COMPLETED', 'EXPIRED_HOLD'].includes(status) && (
              <Button variant="ghost" onClick={() => setCancelOpen(true)}>
                <XCircle className="h-4 w-4 text-[var(--dx-danger)]" />
              </Button>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-[6px] border border-[var(--dx-danger-border)] bg-[var(--dx-danger-soft)] px-3.5 py-2 text-[13px] text-[var(--dx-danger)]">
          <AlertCircle className="h-4 w-4 shrink-0" /> <span>{error}</span>
        </div>
      )}

      {/* Horizontal Scrollable Tab Bar */}
      <div className="flex gap-1 overflow-x-auto border-b border-[var(--dx-border)] pb-0.5">
        {visibleTabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`whitespace-nowrap px-3 py-2 text-[12.5px] font-medium border-b-2 transition-colors cursor-pointer ${
              tab === t.key
                ? 'border-[var(--dx-brand)] text-[var(--dx-brand)]'
                : 'border-transparent text-[var(--dx-text-secondary)] hover:text-[var(--dx-navy)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab Body */}
      {tab === 'overview' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle>Event Summary</CardTitle></CardHeader>
            <CardContent className="divide-y divide-[var(--dx-border)] text-[13px]">
              <KV label="Hall(s)" value={String(b.hallName ?? '—')} />
              <KV label="Branch" value={String(b.branchName ?? '—')} />
              <KV label="Event Type" value={String(b.eventType ?? '—')} />
              <KV label="Guaranteed Guests" value={String(b.guaranteedGuests ?? '—')} />
              <KV label="Buffer Guests" value={String(b.bufferGuests ?? 0)} />
              <KV label="Actual Guests" value={String(b.actualGuests ?? '—')} />
              <KV label="Settlement Status" value={String(b.settlementStatus ?? 'PENDING')} />
            </CardContent>
          </Card>

          {showFin && (
            <Card>
              <CardHeader><CardTitle>Financial Summary (Authoritative Ledger)</CardTitle></CardHeader>
              <CardContent className="divide-y divide-[var(--dx-border)] text-[13px] tabular-nums">
                <KV label="Estimated Total" value={`Rs. ${fmt(b.estimatedTotalPaisa)}`} />
                <KV label="Advances / Payments" value={`Rs. ${fmt(b.advancesReceivedPaisa)}`} />
                <KV label="Unallocated Advances" value={`Rs. ${fmt(b.unallocatedAdvancesPaisa)}`} />
                <KV label="Security Deposits (separate)" value={`Rs. ${fmt(b.securityDepositsPaisa)}`} />
                <KV label="Issued Invoices" value={`Rs. ${fmt(b.invoicedTotalPaisa)}`} />
                <KV label="Remaining Est. Balance" value={`Rs. ${fmt(b.remainingEstimatedPaisa)}`} />
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {tab === 'payments' && showFin && (
        <Card>
          <CardHeader>
            <CardTitle>Booking Payments &amp; Milestones</CardTitle>
            <Link href="/payments" className="text-[12px] font-medium text-[var(--dx-brand)] hover:underline">
              Open Payments Ledger
            </Link>
          </CardHeader>
          <CardContent className="space-y-4">
            {detail.milestones && detail.milestones.length > 0 && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {detail.milestones.map((m) => (
                  <div key={m.id} className="rounded-[6px] border border-[var(--dx-border)] p-3 text-[12.5px]">
                    <div className="font-medium text-[var(--dx-navy)]">{m.title}</div>
                    <div className="mt-0.5 font-bold text-[var(--dx-brand)] tabular-nums">Rs. {fmt(m.amountPaisa)}</div>
                    {m.dueDateBs && <div className="text-[11px] text-[var(--dx-text-muted)]">Due {m.dueDateBs} BS</div>}
                  </div>
                ))}
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead className="border-y border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11px] uppercase text-[var(--dx-text-secondary)]">
                  <tr>
                    <th className="px-3 py-2">Receipt</th>
                    <th className="px-3 py-2">Ledger</th>
                    <th className="px-3 py-2">Method</th>
                    <th className="px-3 py-2">Date (BS)</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--dx-border)] tabular-nums">
                  {(detail.payments ?? []).length === 0 ? (
                    <tr><td colSpan={5} className="px-3 py-6 text-center text-[var(--dx-text-secondary)]">No payments linked to this booking yet.</td></tr>
                  ) : (
                    (detail.payments ?? []).map((p) => (
                      <tr key={p.id}>
                        <td className="px-3 py-2 font-mono">{p.receiptNumber}</td>
                        <td className="px-3 py-2">{p.ledgerType.replaceAll('_', ' ')}</td>
                        <td className="px-3 py-2">{p.method}</td>
                        <td className="px-3 py-2">{p.paymentDateBs}</td>
                        <td className="px-3 py-2 text-right font-semibold">{fmt(p.amountPaisa)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {tab === 'history' && (
        <Card>
          <CardHeader><CardTitle>Immutable Change History</CardTitle></CardHeader>
          <CardContent className="divide-y divide-[var(--dx-border)] text-[12.5px]">
            {detail.history.map((h) => (
              <div key={h.id} className="flex items-start justify-between gap-2 py-2.5">
                <div>
                  <div className="font-medium text-[var(--dx-navy)]">{h.action.replaceAll('_', ' ')}</div>
                  {h.reason && <div className="text-[var(--dx-text-secondary)]">{h.reason}</div>}
                </div>
                <span className="text-[11px] font-mono text-[var(--dx-text-muted)]">{h.createdAt.slice(0, 16).replace('T', ' ')}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {['schedule', 'customer', 'menu', 'beos', 'team', 'expenses', 'documents'].includes(tab) && (
        <Card>
          <CardContent className="p-5 text-[13px] text-[var(--dx-text-secondary)] space-y-2">
            {tab === 'beos' && (
              <div>
                Manage kitchen, decoration, and floor execution sheets under{' '}
                <Link href="/venue/event-orders" className="text-[var(--dx-brand)] font-medium hover:underline">Banquet Event Orders</Link>.
              </div>
            )}
            {tab === 'documents' && showFin && (
              <div className="space-y-2">
                <div>Linked issued/draft invoices:</div>
                {(detail.invoices ?? []).map((inv) => (
                  <div key={inv.id} className="flex items-center justify-between border border-[var(--dx-border)] rounded p-2.5">
                    <Link href={`/invoices/${inv.id}`} className="font-mono text-[var(--dx-brand)] hover:underline">
                      {inv.invoiceNumber ?? 'DRAFT'}
                    </Link>
                    <span className="tabular-nums font-medium">Rs. {fmt(inv.grandTotalPaisa)}</span>
                  </div>
                ))}
                <Link href="/venue/settlement" className="inline-block text-[var(--dx-brand)] font-medium hover:underline pt-1">
                  Open Final Event Settlement
                </Link>
              </div>
            )}
            {tab === 'customer' && showFin && (
              <div className="space-y-1 text-[var(--dx-navy)]">
                <div className="font-semibold">{String(b.customerName ?? '—')}</div>
                <div>{String(b.customerPhone ?? '')} · {String(b.customerEmail ?? '')}</div>
                {b.customerPan ? <div className="font-mono">PAN: {String(b.customerPan)}</div> : null}
              </div>
            )}
            {tab === 'expenses' && showFin && (
              <div>
                View direct event costs and contribution margin under{' '}
                <Link href="/venue/profitability" className="text-[var(--dx-brand)] font-medium hover:underline">Event Profitability</Link>
                {' '}or record expenses under{' '}
                <Link href="/expenses" className="text-[var(--dx-brand)] font-medium hover:underline">Operating Expenses</Link>.
              </div>
            )}
            {['schedule', 'menu', 'team'].includes(tab) && (
              <div className="space-y-1">
                <div><strong className="text-[var(--dx-navy)]">Customer notes:</strong> {String(b.customerNotes ?? 'None')}</div>
                <div><strong className="text-[var(--dx-navy)]">Internal notes:</strong> {String(b.internalNotes ?? 'None')}</div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Cancel Modal */}
      {cancelOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b40]/45 p-4">
          <Card className="w-full max-w-md shadow-xl">
            <CardHeader><CardTitle>Cancel Booking</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <p className="text-[12.5px] text-[var(--dx-text-secondary)]">
                Releases reserved hall availability immediately while preserving all financial records and audit history.
              </p>
              <Input required placeholder="Mandatory cancellation reason" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setCancelOpen(false)}>Back</Button>
                <Button onClick={() => void doStatus('CANCELLED', cancelReason)} disabled={!cancelReason.trim() || busy}>Confirm cancel</Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Reschedule Modal */}
      {reschedOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b40]/45 p-4">
          <Card className="w-full max-w-md shadow-xl">
            <CardHeader><CardTitle>Reschedule Booking</CardTitle></CardHeader>
            <CardContent>
              <form onSubmit={doReschedule} className="space-y-3">
                <div className="space-y-1">
                  <Label>New Event Date</Label>
                  <Input type="date" required value={reschedForm.eventDateAd} onChange={(e) => setReschedForm((f) => ({ ...f, eventDateAd: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label>New Shift</Label>
                  <SelectNative value={reschedForm.shiftType} onChange={(e) => setReschedForm((f) => ({ ...f, shiftType: e.target.value }))}>
                    <option value="MORNING">Morning</option>
                    <option value="DAY">Day</option>
                    <option value="EVENING">Evening</option>
                    <option value="FULL_DAY">Full Day</option>
                  </SelectNative>
                </div>
                <div className="space-y-1">
                  <Label>Reason</Label>
                  <Input value={reschedForm.reason} onChange={(e) => setReschedForm((f) => ({ ...f, reason: e.target.value }))} placeholder="Customer date change" />
                </div>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" onClick={() => setReschedOpen(false)}>Cancel</Button>
                  <Button type="submit" disabled={busy}>Reschedule</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Record Advance Modal (delegates directly to Phase 2 /api/payments) */}
      {payOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b40]/45 p-4">
          <Card className="w-full max-w-md shadow-xl">
            <CardHeader><CardTitle>Record Booking Payment</CardTitle></CardHeader>
            <CardContent>
              <form onSubmit={doRecordPayment} className="space-y-3">
                <div className="space-y-1">
                  <Label>Ledger type</Label>
                  <SelectNative value={payForm.ledgerType} onChange={(e) => setPayForm((f) => ({ ...f, ledgerType: e.target.value }))}>
                    <option value="CUSTOMER_ADVANCE">Customer Advance</option>
                    <option value="SECURITY_DEPOSIT">Refundable Security Deposit</option>
                    <option value="RECEIVABLE_PAYMENT">Receivable Payment</option>
                  </SelectNative>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label>Amount (NPR)</Label>
                    <Input required value={payForm.amount} onChange={(e) => setPayForm((f) => ({ ...f, amount: e.target.value }))} className="text-right tabular-nums" />
                  </div>
                  <div className="space-y-1">
                    <Label>Method</Label>
                    <SelectNative value={payForm.method} onChange={(e) => setPayForm((f) => ({ ...f, method: e.target.value }))}>
                      <option value="BANK_TRANSFER">Bank Transfer</option>
                      <option value="CASH">Cash</option>
                      <option value="FONEPAY_QR">Fonepay / QR</option>
                      <option value="ESEWA">eSewa</option>
                      <option value="KHALTI">Khalti</option>
                      <option value="CHEQUE">Cheque</option>
                    </SelectNative>
                  </div>
                </div>
                <div className="space-y-1">
                  <Label>Reference No</Label>
                  <Input value={payForm.referenceNo} onChange={(e) => setPayForm((f) => ({ ...f, referenceNo: e.target.value }))} />
                </div>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" onClick={() => setPayOpen(false)}>Cancel</Button>
                  <Button type="submit" disabled={busy}>Record payment</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

function KV({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between py-2">
      <span className="text-[var(--dx-text-secondary)]">{label}</span>
      <span className="font-medium text-[var(--dx-navy)]">{value}</span>
    </div>
  );
}
