'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Plus,
  Printer,
  Copy,
  ArrowRightLeft,
  MessageCircle,
  X,
  Check,
  AlertCircle,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, SelectNative } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatNpr, type NumberGrouping, type TaxClass } from '@/lib/money';
import { formatDualDate } from '@/lib/nepali-date';

interface QuoteRow {
  id: string;
  quoteNumber: string;
  customerName: string;
  customerPhone: string | null;
  status: string;
  quoteDateBs: string;
  quoteDateAd: string;
  validUntilAd: string | null;
  grandTotalPaisa: string;
  convertedInvoiceId: string | null;
}

export function QuotationsClient({
  initialQuotes,
  customers,
  catalog,
  branches,
  todayAd,
  numberFormat,
}: {
  initialQuotes: QuoteRow[];
  customers: Array<{ id: string; name: string }>;
  catalog: Array<{ id: string; name: string; unit: string; sellingPricePaisa: string; taxClass: TaxClass }>;
  branches: Array<{ id: string; name: string; isDefault: boolean }>;
  todayAd: string;
  numberFormat: NumberGrouping;
}) {
  const router = useRouter();
  const [quotes, setQuotes] = React.useState(initialQuotes);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const defaultBranch = branches.find((b) => b.isDefault) ?? branches[0];
  const [form, setForm] = React.useState({
    customerId: customers[0]?.id ?? '',
    branchId: defaultBranch?.id ?? '',
    quoteDateAd: todayAd,
    validUntilAd: '',
    terms: 'Quotation valid for 15 days.',
    title: catalog[0]?.name ?? '',
    unit: catalog[0]?.unit ?? 'Unit',
    quantity: '1',
    rate: catalog[0] ? (BigInt(catalog[0].sellingPricePaisa) / 100n).toString() : '0',
    taxClass: (catalog[0]?.taxClass ?? 'TAXABLE_13') as TaxClass,
  });

  const fmt = (p: string) => formatNpr(BigInt(p), { grouping: numberFormat });

  async function refresh() {
    const res = await fetch('/api/quotations');
    if (res.ok) {
      const json = (await res.json()) as { quotations: QuoteRow[] };
      setQuotes(json.quotations);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/quotations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: form.customerId,
          branchId: form.branchId,
          quoteDateAd: form.quoteDateAd,
          validUntilAd: form.validUntilAd || null,
          terms: form.terms,
          lines: [
            {
              title: form.title,
              unit: form.unit,
              quantity: form.quantity,
              rate: form.rate,
              taxClass: form.taxClass,
            },
          ],
        }),
      });
      const json = (await res.json()) as { quoteNumber?: string; error?: string };
      if (!res.ok) {
        setMsg({ type: 'err', text: json.error ?? 'Failed to create quotation' });
        return;
      }
      setModalOpen(false);
      setMsg({ type: 'ok', text: `Created quotation ${json.quoteNumber}.` });
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleConvert(id: string) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/quotations/${id}/convert`, { method: 'POST' });
      const json = (await res.json()) as { invoiceId?: string; error?: string };
      if (!res.ok || !json.invoiceId) {
        setMsg({ type: 'err', text: json.error ?? 'Conversion failed' });
        return;
      }
      router.push(`/invoices/${json.invoiceId}/edit`);
    } finally {
      setBusy(false);
    }
  }

  async function handleDuplicate(id: string) {
    const res = await fetch(`/api/quotations/${id}/duplicate`, { method: 'POST' });
    if (res.ok) {
      setMsg({ type: 'ok', text: 'Quotation duplicated as a new draft.' });
      await refresh();
    }
  }

  async function setStatus(id: string, status: 'SENT' | 'ACCEPTED' | 'REJECTED') {
    const res = await fetch(`/api/quotations/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    if (res.ok) await refresh();
  }

  const toneFor = (st: string) =>
    st === 'ACCEPTED' || st === 'CONVERTED'
      ? 'success'
      : st === 'SENT'
        ? 'info'
        : st === 'REJECTED' || st === 'EXPIRED'
          ? 'danger'
          : 'neutral';

  return (
    <div className="mx-auto max-w-[1320px] space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            Quotations &amp; Estimates
          </h1>
          <p className="mt-0.5 text-[13px] text-[var(--dx-text-secondary)]">
            Prepare estimates without consuming invoice sequence numbers and convert cleanly into drafts.
          </p>
        </div>
        <Button onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" /> New quotation
        </Button>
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
                <th className="px-4 py-2.5">Quote #</th>
                <th className="px-4 py-2.5">Customer</th>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Valid Until</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Estimate (NPR)</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--dx-border)]">
              {quotes.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-[var(--dx-text-secondary)]">
                    No quotations yet. Create your first estimate above.
                  </td>
                </tr>
              ) : (
                quotes.map((q) => {
                  const dual = formatDualDate(q.quoteDateAd);
                  const waText = encodeURIComponent(
                    `Hello ${q.customerName}, your estimate ${q.quoteNumber} totaling NPR ${fmt(q.grandTotalPaisa)} is ready.`,
                  );
                  const waHref = q.customerPhone
                    ? `https://wa.me/${q.customerPhone.replace(/\D/g, '')}?text=${waText}`
                    : `https://wa.me/?text=${waText}`;
                  return (
                    <tr key={q.id} className="hover:bg-[var(--dx-surface-muted)]/60">
                      <td className="px-4 py-2.5 font-mono text-[12px] font-medium text-[var(--dx-brand)] whitespace-nowrap">
                        {q.quoteNumber}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-[var(--dx-navy)]">{q.customerName}</td>
                      <td className="px-4 py-2.5 tabular-nums whitespace-nowrap">
                        <div>{dual.bs}</div>
                        <div className="text-[11px] text-[var(--dx-text-secondary)]">{dual.ad}</div>
                      </td>
                      <td className="px-4 py-2.5 tabular-nums text-[var(--dx-text-secondary)]">{q.validUntilAd ?? '—'}</td>
                      <td className="px-4 py-2.5"><Badge tone={toneFor(q.status)}>{q.status}</Badge></td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-semibold">{fmt(q.grandTotalPaisa)}</td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1">
                        {q.status === 'DRAFT' && (
                          <Button variant="outline" size="sm" onClick={() => setStatus(q.id, 'SENT')}>Send</Button>
                        )}
                        {q.status === 'SENT' && (
                          <Button variant="outline" size="sm" onClick={() => setStatus(q.id, 'ACCEPTED')}>Accept</Button>
                        )}
                        {q.status !== 'CONVERTED' && (
                          <Button variant="outlineBrand" size="sm" disabled={busy} onClick={() => handleConvert(q.id)} title="Convert to Draft Invoice">
                            <ArrowRightLeft className="h-3 w-3" /> Convert
                          </Button>
                        )}
                        {q.convertedInvoiceId && (
                          <Button asChild variant="outline" size="sm">
                            <Link href={`/invoices/${q.convertedInvoiceId}`}>View Invoice</Link>
                          </Button>
                        )}
                        <Button asChild variant="ghost" size="icon" title="Share via WhatsApp (explicit user action)">
                          <a href={waHref} target="_blank" rel="noreferrer">
                            <MessageCircle className="h-3.5 w-3.5 text-[var(--dx-brand)]" />
                          </a>
                        </Button>
                        <Button variant="ghost" size="icon" title="Duplicate" onClick={() => handleDuplicate(q.id)}>
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                        <Button asChild variant="ghost" size="icon" title="Print PDF">
                          <a href={`/api/quotations/${q.id}/pdf`} target="_blank" rel="noreferrer">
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
              <CardTitle>New Quotation / Estimate</CardTitle>
              <button type="button" onClick={() => setModalOpen(false)} className="rounded p-1 hover:bg-[var(--dx-surface-muted)]">
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreate} className="space-y-3">
                <div className="space-y-1">
                  <Label>Customer *</Label>
                  <SelectNative required value={form.customerId} onChange={(e) => setForm((f) => ({ ...f, customerId: e.target.value }))}>
                    {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </SelectNative>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1"><Label>Date</Label><Input type="date" required value={form.quoteDateAd} onChange={(e) => setForm((f) => ({ ...f, quoteDateAd: e.target.value }))} /></div>
                  <div className="space-y-1"><Label>Valid Until</Label><Input type="date" value={form.validUntilAd} onChange={(e) => setForm((f) => ({ ...f, validUntilAd: e.target.value }))} /></div>
                </div>
                <div className="space-y-1">
                  <Label>Item Title *</Label>
                  <Input required value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1"><Label>Qty</Label><Input required value={form.quantity} onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))} className="tabular-nums" /></div>
                  <div className="space-y-1"><Label>Unit</Label><Input required value={form.unit} onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))} /></div>
                  <div className="space-y-1"><Label>Rate (NPR)</Label><Input required inputMode="decimal" value={form.rate} onChange={(e) => setForm((f) => ({ ...f, rate: e.target.value }))} className="tabular-nums" /></div>
                </div>
                <div className="space-y-1"><Label>Terms</Label><Input value={form.terms} onChange={(e) => setForm((f) => ({ ...f, terms: e.target.value }))} /></div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
                  <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Create quotation'}</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
