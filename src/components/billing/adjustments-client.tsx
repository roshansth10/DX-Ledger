'use client';

import * as React from 'react';
import { Plus, Printer, X, Check, AlertCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, SelectNative } from '@/components/ui/input';
import { formatNpr, type NumberGrouping, type TaxClass } from '@/lib/money';
import { formatDualDate } from '@/lib/nepali-date';

interface NoteRow {
  id: string;
  noteNumber: string | null;
  originalInvoiceNumber: string | null;
  customerName: string;
  status: string;
  noteDateBs: string;
  noteDateAd: string;
  reason: string;
  taxablePaisa: string;
  vatPaisa: string;
  grandTotalPaisa: string;
}

export function AdjustmentsClient({
  type,
  initialNotes,
  issuedInvoices,
  todayAd,
  numberFormat,
  canApprove,
}: {
  type: 'CREDIT' | 'DEBIT';
  initialNotes: NoteRow[];
  issuedInvoices: Array<{ id: string; invoiceNumber: string | null; customerName: string; grandTotalPaisa: string }>;
  todayAd: string;
  numberFormat: NumberGrouping;
  canApprove: boolean;
}) {
  const [notes, setNotes] = React.useState(initialNotes);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [form, setForm] = React.useState({
    originalInvoiceId: issuedInvoices[0]?.id ?? '',
    noteDateAd: todayAd,
    reason: '',
    lineTitle: type === 'CREDIT' ? 'Adjustment / return' : 'Additional charge',
    quantity: '1',
    rate: '',
    taxClass: 'TAXABLE_13' as TaxClass,
  });

  const apiBase = type === 'CREDIT' ? '/api/credit-notes' : '/api/debit-notes';
  const label = type === 'CREDIT' ? 'Credit Note' : 'Debit Note';
  const fmt = (p: string) => formatNpr(BigInt(p), { grouping: numberFormat });

  async function refresh() {
    const res = await fetch(apiBase);
    if (res.ok) {
      const json = (await res.json()) as { notes: NoteRow[] };
      setNotes(json.notes);
    }
  }

  async function handleIssue(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(apiBase, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          originalInvoiceId: form.originalInvoiceId,
          noteDateAd: form.noteDateAd,
          reason: form.reason,
          lines: [
            {
              title: form.lineTitle,
              unit: 'Unit',
              quantity: form.quantity,
              rate: form.rate,
              taxClass: form.taxClass,
            },
          ],
        }),
      });
      const json = (await res.json()) as { noteNumber?: string; error?: string };
      if (!res.ok) {
        setMsg({ type: 'err', text: json.error ?? `Failed to issue ${label}` });
        return;
      }
      setModalOpen(false);
      setForm((f) => ({ ...f, reason: '', rate: '' }));
      setMsg({ type: 'ok', text: `${label} ${json.noteNumber} issued (immutable).` });
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1280px] space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            {label}s
          </h1>
          <p className="mt-0.5 text-[13px] text-[var(--dx-text-secondary)]">
            Authorized, immutable {type === 'CREDIT' ? 'downward' : 'upward'} adjustments linked to issued invoices.
          </p>
        </div>
        {canApprove && issuedInvoices.length > 0 && (
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" /> Issue {label}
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

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase text-[var(--dx-text-secondary)]">
              <tr>
                <th className="px-4 py-2.5">Note #</th>
                <th className="px-4 py-2.5">Original Invoice</th>
                <th className="px-4 py-2.5">Customer</th>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Reason</th>
                <th className="px-4 py-2.5 text-right">VAT</th>
                <th className="px-4 py-2.5 text-right">Total (NPR)</th>
                <th className="px-4 py-2.5 text-right">PDF</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--dx-border)]">
              {notes.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-[var(--dx-text-secondary)]">
                    No {label.toLowerCase()}s issued yet.
                  </td>
                </tr>
              ) : (
                notes.map((n) => {
                  const dual = formatDualDate(n.noteDateAd);
                  return (
                    <tr key={n.id}>
                      <td className="px-4 py-2.5 font-mono text-[12px] font-medium text-[var(--dx-brand)] whitespace-nowrap">
                        {n.noteNumber}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[12px]">{n.originalInvoiceNumber}</td>
                      <td className="px-4 py-2.5 font-medium text-[var(--dx-navy)]">{n.customerName}</td>
                      <td className="px-4 py-2.5 tabular-nums whitespace-nowrap">
                        <div>{dual.bs}</div>
                        <div className="text-[11px] text-[var(--dx-text-secondary)]">{dual.ad}</div>
                      </td>
                      <td className="px-4 py-2.5 text-[var(--dx-text-secondary)] max-w-xs truncate">{n.reason}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{fmt(n.vatPaisa)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-semibold">{fmt(n.grandTotalPaisa)}</td>
                      <td className="px-4 py-2.5 text-right">
                        <Button asChild variant="ghost" size="icon">
                          <a href={`${apiBase}/${n.id}/pdf`} target="_blank" rel="noreferrer">
                            <Printer className="h-3.5 w-3.5" />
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
      </Card>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b40]/45 p-4">
          <Card className="w-full max-w-lg shadow-xl">
            <CardHeader>
              <CardTitle>Issue {label} (DEMO)</CardTitle>
              <button type="button" onClick={() => setModalOpen(false)} className="rounded p-1 hover:bg-[var(--dx-surface-muted)]">
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleIssue} className="space-y-3">
                <div className="space-y-1">
                  <Label>Original Issued Invoice *</Label>
                  <SelectNative required value={form.originalInvoiceId} onChange={(e) => setForm((f) => ({ ...f, originalInvoiceId: e.target.value }))}>
                    {issuedInvoices.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoiceNumber} — {inv.customerName} (NPR {fmt(inv.grandTotalPaisa)})
                      </option>
                    ))}
                  </SelectNative>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label>Note Date *</Label>
                    <Input type="date" required value={form.noteDateAd} onChange={(e) => setForm((f) => ({ ...f, noteDateAd: e.target.value }))} />
                  </div>
                  <div className="space-y-1">
                    <Label>Tax Class</Label>
                    <SelectNative value={form.taxClass} onChange={(e) => setForm((f) => ({ ...f, taxClass: e.target.value as TaxClass }))}>
                      <option value="TAXABLE_13">VAT 13%</option>
                      <option value="EXEMPT">Exempt</option>
                      <option value="NON_VAT">Non-VAT</option>
                    </SelectNative>
                  </div>
                </div>
                <div className="space-y-1">
                  <Label>Mandatory Reason *</Label>
                  <Input required value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} placeholder="e.g. Returned items / billing rate correction" />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-3 space-y-1"><Label>Line Item Description *</Label><Input required value={form.lineTitle} onChange={(e) => setForm((f) => ({ ...f, lineTitle: e.target.value }))} /></div>
                  <div className="space-y-1"><Label>Qty *</Label><Input required value={form.quantity} onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))} className="tabular-nums" /></div>
                  <div className="col-span-2 space-y-1"><Label>Rate before VAT (NPR) *</Label><Input required inputMode="decimal" value={form.rate} onChange={(e) => setForm((f) => ({ ...f, rate: e.target.value }))} className="tabular-nums" /></div>
                </div>
                <div className="rounded-[6px] bg-[var(--dx-info-soft)] px-3 py-2 text-[11.5px] text-[var(--dx-info)]">
                  Issued {label.toLowerCase()}s are permanently immutable. Credit notes cannot exceed the remaining invoice value.
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
                  <Button type="submit" disabled={busy}>{busy ? 'Issuing...' : `Issue ${label}`}</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
