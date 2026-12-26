'use client';

import * as React from 'react';
import { Plus, X } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, SelectNative } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatNpr, type NumberGrouping } from '@/lib/money';

interface AddonDto {
  id: string;
  sku: string | null;
  name: string;
  category: string;
  unit: string;
  pricingMethod: string;
  sellingPricePaisa: string;
  taxClass: string;
  description: string | null;
}

export function AddonsClient({
  initialAddons,
  numberFormat,
}: {
  initialAddons: AddonDto[];
  numberFormat: NumberGrouping;
}) {
  const [addons, setAddons] = React.useState(initialAddons);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [form, setForm] = React.useState({
    sku: '',
    name: '',
    category: 'Decoration',
    unit: 'Event',
    pricingMethod: 'FIXED',
    sellingPrice: '',
    taxClass: 'TAXABLE_13',
    description: '',
  });

  const fmt = (p: string) => formatNpr(BigInt(p), { grouping: numberFormat });

  async function refresh() {
    const res = await fetch('/api/venue/addons');
    if (res.ok) {
      const json = (await res.json()) as { addons: AddonDto[] };
      setAddons(json.addons);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/venue/addons', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    });
    if (res.ok) {
      setModalOpen(false);
      setForm({ sku: '', name: '', category: 'Decoration', unit: 'Event', pricingMethod: 'FIXED', sellingPrice: '', taxClass: 'TAXABLE_13', description: '' });
      await refresh();
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            Add-ons &amp; Extra Services
          </h1>
          <p className="text-[13px] text-[var(--dx-text-secondary)]">
            Stored in your Products &amp; Services catalogue to guarantee consistent pricing across quotations and invoices.
          </p>
        </div>
        <Button onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" /> Add service
        </Button>
      </div>

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-[13px]">
            <thead className="border-b border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--dx-text-secondary)]">
              <tr>
                <th className="px-4 py-2.5">Service</th>
                <th className="px-4 py-2.5">Category</th>
                <th className="px-4 py-2.5">Pricing Basis</th>
                <th className="px-4 py-2.5">Tax</th>
                <th className="px-4 py-2.5 text-right">Rate (NPR)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--dx-border)]">
              {addons.map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-[var(--dx-navy)]">{a.name}</div>
                    <div className="text-[11.5px] text-[var(--dx-text-secondary)]">{a.sku ?? a.description ?? ''}</div>
                  </td>
                  <td className="px-4 py-2.5">{a.category}</td>
                  <td className="px-4 py-2.5">
                    <Badge tone="neutral">{a.pricingMethod.replaceAll('_', ' ')}</Badge>
                  </td>
                  <td className="px-4 py-2.5 text-[12px] text-[var(--dx-text-secondary)]">{a.taxClass}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-[var(--dx-navy)]">
                    {fmt(a.sellingPricePaisa)} / {a.unit}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b40]/45 p-4">
          <Card className="w-full max-w-md shadow-xl">
            <CardHeader>
              <CardTitle>Add Venue Add-on</CardTitle>
              <button type="button" onClick={() => setModalOpen(false)}><X className="h-4 w-4" /></button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSave} className="space-y-3">
                <div className="space-y-1">
                  <Label>Service name *</Label>
                  <Input required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label>Category</Label>
                    <Input value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))} />
                  </div>
                  <div className="space-y-1">
                    <Label>Pricing basis</Label>
                    <SelectNative value={form.pricingMethod} onChange={(e) => setForm((f) => ({ ...f, pricingMethod: e.target.value }))}>
                      {['FIXED', 'PER_GUEST', 'PER_PLATE', 'PER_HOUR', 'PER_QUANTITY', 'CUSTOM'].map((m) => (
                        <option key={m} value={m}>{m.replaceAll('_', ' ')}</option>
                      ))}
                    </SelectNative>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label>Rate (NPR) *</Label>
                    <Input required value={form.sellingPrice} onChange={(e) => setForm((f) => ({ ...f, sellingPrice: e.target.value }))} className="text-right tabular-nums" />
                  </div>
                  <div className="space-y-1">
                    <Label>Unit</Label>
                    <Input value={form.unit} onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))} />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
                  <Button type="submit">Save add-on</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
