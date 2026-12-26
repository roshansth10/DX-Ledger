'use client';

import * as React from 'react';
import { Plus, Search, Columns3, List, AlertTriangle, X } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, SelectNative } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatNpr, type NumberGrouping } from '@/lib/money';
import type { InquiryDto } from '@/modules/venue/inquiries';

const PIPELINE_STAGES = [
  { key: 'INQUIRY', label: 'Inquiry' },
  { key: 'SITE_VISIT', label: 'Site Visit' },
  { key: 'QUOTED', label: 'Quoted' },
  { key: 'NEGOTIATION', label: 'Negotiation' },
  { key: 'CONFIRMED', label: 'Confirmed' },
  { key: 'LOST', label: 'Lost' },
] as const;

export function InquiriesClient({
  initialInquiries,
  halls,
  branches,
  numberFormat,
}: {
  initialInquiries: InquiryDto[];
  halls: Array<{ id: string; name: string }>;
  branches: Array<{ id: string; name: string }>;
  numberFormat: NumberGrouping;
}) {
  const [items, setItems] = React.useState(initialInquiries);
  const [view, setView] = React.useState<'kanban' | 'list'>('kanban');
  const [search, setSearch] = React.useState('');
  const [modalOpen, setModalOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const [form, setForm] = React.useState({
    branchId: branches[0]?.id ?? '',
    contactName: '',
    phone: '',
    email: '',
    eventType: 'WEDDING',
    source: 'WHATSAPP',
    preferredDateAd: '',
    preferredShift: 'EVENING',
    interestedHallId: halls[0]?.id ?? '',
    estimatedGuests: '250',
    estimatedValue: '',
    notes: '',
  });

  const fmt = (p: string | null) => (p ? `Rs. ${formatNpr(BigInt(p), { grouping: numberFormat })}` : '—');

  async function refresh(nextSearch = search) {
    const qs = nextSearch.trim() ? `?search=${encodeURIComponent(nextSearch.trim())}` : '';
    const res = await fetch(`/api/venue/inquiries${qs}`);
    if (res.ok) {
      const json = (await res.json()) as { inquiries: InquiryDto[] };
      setItems(json.inquiries);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/venue/inquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          preferredDateAd: form.preferredDateAd || null,
          interestedHallId: form.interestedHallId || null,
          estimatedGuests: Number(form.estimatedGuests || 0) || null,
          estimatedValue: form.estimatedValue || undefined,
        }),
      });
      if (res.ok) {
        setModalOpen(false);
        setForm((f) => ({ ...f, contactName: '', phone: '', email: '', estimatedValue: '', notes: '' }));
        await refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  async function moveStage(id: string, stage: string) {
    const res = await fetch(`/api/venue/inquiries/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stage }),
    });
    if (res.ok) await refresh();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            Inquiries &amp; CRM Pipeline
          </h1>
          <p className="text-[13px] text-[var(--dx-text-secondary)]">
            Track leads from inquiry to site visit, quotation, negotiation, and confirmed booking.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-[6px] border border-[var(--dx-border)] overflow-hidden">
            <button
              type="button"
              onClick={() => setView('kanban')}
              className={`inline-flex items-center gap-1 px-2.5 h-9 text-[12.5px] font-medium cursor-pointer ${
                view === 'kanban' ? 'bg-[var(--dx-brand)] text-white' : 'bg-[var(--dx-surface)] text-[var(--dx-navy)]'
              }`}
            >
              <Columns3 className="h-3.5 w-3.5" /> Board
            </button>
            <button
              type="button"
              onClick={() => setView('list')}
              className={`inline-flex items-center gap-1 px-2.5 h-9 text-[12.5px] font-medium cursor-pointer ${
                view === 'list' ? 'bg-[var(--dx-brand)] text-white' : 'bg-[var(--dx-surface)] text-[var(--dx-navy)]'
              }`}
            >
              <List className="h-3.5 w-3.5" /> List
            </button>
          </div>
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" /> New inquiry
          </Button>
        </div>
      </div>

      <div className="relative max-w-sm">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dx-text-muted)]" />
        <Input
          value={search}
          onChange={(e) => { setSearch(e.target.value); void refresh(e.target.value); }}
          placeholder="Search name, phone or event type..."
          className="pl-8"
        />
      </div>

      {view === 'kanban' ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3 xl:grid-cols-6 overflow-x-auto">
          {PIPELINE_STAGES.map((st) => {
            const cols = items.filter((i) => i.stage === st.key || (st.key === 'QUOTED' && i.stage === 'QUOTATION'));
            return (
              <div key={st.key} className="rounded-[8px] border border-[var(--dx-border)] bg-[var(--dx-surface-muted)] p-2.5 space-y-2 min-w-[200px]">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11.5px] font-semibold uppercase tracking-wide text-[var(--dx-navy)]">
                    {st.label}
                  </span>
                  <Badge tone="neutral">{cols.length}</Badge>
                </div>
                {cols.map((inq) => (
                  <Card key={inq.id}>
                    <CardContent className="p-2.5 space-y-1.5 text-[12px]">
                      <div className="font-semibold text-[var(--dx-navy)]">{inq.contactName}</div>
                      <div className="text-[11px] text-[var(--dx-text-secondary)]">
                        {inq.eventType} · {inq.estimatedGuests ?? '—'} pax
                      </div>
                      <div className="text-[11px] font-mono text-[var(--dx-text-muted)]">{inq.phone}</div>
                      {inq.preferredDateBs && (
                        <div className="text-[11px] text-[var(--dx-brand)]">{inq.preferredDateBs} BS</div>
                      )}
                      {inq.duplicateCustomers.length > 0 && (
                        <div className="flex items-center gap-1 text-[10.5px] text-amber-700 bg-amber-50 rounded px-1.5 py-0.5">
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                          <span className="truncate">Matches {inq.duplicateCustomers[0]!.name}</span>
                        </div>
                      )}
                      <SelectNative
                        value={inq.stage === 'QUOTATION' ? 'QUOTED' : inq.stage}
                        onChange={(e) => void moveStage(inq.id, e.target.value)}
                        className="h-7 text-[11px]"
                        aria-label={`Stage for ${inq.contactName}`}
                      >
                        {PIPELINE_STAGES.map((opt) => (
                          <option key={opt.key} value={opt.key}>{opt.label}</option>
                        ))}
                      </SelectNative>
                    </CardContent>
                  </Card>
                ))}
              </div>
            );
          })}
        </div>
      ) : (
        <Card>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-[13px]">
              <thead className="border-b border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--dx-text-secondary)]">
                <tr>
                  <th className="px-4 py-2.5">Contact</th>
                  <th className="px-4 py-2.5">Event</th>
                  <th className="px-4 py-2.5">Preferred Date</th>
                  <th className="px-4 py-2.5 text-right">Guests</th>
                  <th className="px-4 py-2.5 text-right">Est. Value</th>
                  <th className="px-4 py-2.5">Stage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dx-border)]">
                {items.map((inq) => (
                  <tr key={inq.id}>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-[var(--dx-navy)]">{inq.contactName}</div>
                      <div className="text-[11.5px] font-mono text-[var(--dx-text-secondary)]">{inq.phone}</div>
                    </td>
                    <td className="px-4 py-2.5">{inq.eventType}</td>
                    <td className="px-4 py-2.5">{inq.preferredDateBs ?? '—'}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{inq.estimatedGuests ?? '—'}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{fmt(inq.estimatedValuePaisa)}</td>
                    <td className="px-4 py-2.5">
                      <Badge tone={inq.stage === 'CONFIRMED' ? 'success' : inq.stage === 'LOST' ? 'danger' : 'info'}>
                        {inq.stage}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b40]/45 p-4">
          <Card className="w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-xl">
            <CardHeader>
              <CardTitle>New Inquiry</CardTitle>
              <button type="button" onClick={() => setModalOpen(false)}><X className="h-4 w-4" /></button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreate} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1 sm:col-span-2">
                  <Label>Contact name *</Label>
                  <Input required value={form.contactName} onChange={(e) => setForm((f) => ({ ...f, contactName: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label>Phone *</Label>
                  <Input required value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label>Email</Label>
                  <Input type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label>Event type</Label>
                  <SelectNative value={form.eventType} onChange={(e) => setForm((f) => ({ ...f, eventType: e.target.value }))}>
                    {['WEDDING', 'RECEPTION', 'ENGAGEMENT', 'BRATABANDHA', 'BIRTHDAY', 'ANNIVERSARY', 'CORPORATE', 'CONFERENCE', 'SEMINAR', 'OTHER'].map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </SelectNative>
                </div>
                <div className="space-y-1">
                  <Label>Source</Label>
                  <SelectNative value={form.source} onChange={(e) => setForm((f) => ({ ...f, source: e.target.value }))}>
                    {['WALK_IN', 'PHONE', 'WHATSAPP', 'WEBSITE', 'REFERRAL', 'SOCIAL'].map((s) => (
                      <option key={s} value={s}>{s.replace('_', ' ')}</option>
                    ))}
                  </SelectNative>
                </div>
                <div className="space-y-1">
                  <Label>Preferred date</Label>
                  <Input type="date" value={form.preferredDateAd} onChange={(e) => setForm((f) => ({ ...f, preferredDateAd: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label>Estimated guests</Label>
                  <Input type="number" value={form.estimatedGuests} onChange={(e) => setForm((f) => ({ ...f, estimatedGuests: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label>Interested hall</Label>
                  <SelectNative value={form.interestedHallId} onChange={(e) => setForm((f) => ({ ...f, interestedHallId: e.target.value }))}>
                    <option value="">Any hall</option>
                    {halls.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
                  </SelectNative>
                </div>
                <div className="space-y-1">
                  <Label>Est. value (NPR)</Label>
                  <Input value={form.estimatedValue} onChange={(e) => setForm((f) => ({ ...f, estimatedValue: e.target.value }))} className="text-right tabular-nums" />
                </div>
                <div className="flex justify-end gap-2 pt-2 sm:col-span-2">
                  <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
                  <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Create inquiry'}</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
