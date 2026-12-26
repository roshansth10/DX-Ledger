'use client';

import * as React from 'react';
import { Plus, Search, Archive, RotateCcw, Pencil, X, Check, AlertCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, SelectNative } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatNpr, type NumberGrouping, type TaxClass } from '@/lib/money';
import type { CatalogItemDto } from '@/modules/billing/catalog';

const UNITS = ['Unit', 'Pieces', 'Kilograms', 'Litres', 'Plates', 'Hours', 'Days', 'Packages', 'Services'];

export function CatalogClient({
  initialItems,
  numberFormat,
  canManage,
}: {
  initialItems: CatalogItemDto[];
  numberFormat: NumberGrouping;
  canManage: boolean;
}) {
  const [items, setItems] = React.useState(initialItems);
  const [search, setSearch] = React.useState('');
  const [showArchived, setShowArchived] = React.useState(false);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<CatalogItemDto | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [form, setForm] = React.useState({
    sku: '',
    name: '',
    category: 'Services',
    itemType: 'SERVICE' as CatalogItemDto['itemType'],
    unit: 'Unit',
    sellingPrice: '',
    purchaseCost: '',
    taxClass: 'TAXABLE_13' as TaxClass,
    description: '',
  });

  async function refresh(includeArch = showArchived, q = search) {
    const params = new URLSearchParams();
    if (q.trim()) params.set('search', q.trim());
    if (includeArch) params.set('includeArchived', 'true');
    const res = await fetch(`/api/catalog?${params.toString()}`);
    if (res.ok) {
      const json = (await res.json()) as { items: CatalogItemDto[] };
      setItems(json.items);
    }
  }

  function openNew() {
    setEditing(null);
    setForm({
      sku: '',
      name: '',
      category: 'Services',
      itemType: 'SERVICE',
      unit: 'Unit',
      sellingPrice: '',
      purchaseCost: '',
      taxClass: 'TAXABLE_13',
      description: '',
    });
    setModalOpen(true);
  }

  function openEdit(item: CatalogItemDto) {
    setEditing(item);
    setForm({
      sku: item.sku ?? '',
      name: item.name,
      category: item.category,
      itemType: item.itemType,
      unit: item.unit,
      sellingPrice: (BigInt(item.sellingPricePaisa) / 100n).toString(),
      purchaseCost:
        item.purchaseCostPaisa !== null ? (BigInt(item.purchaseCostPaisa) / 100n).toString() : '',
      taxClass: item.taxClass,
      description: item.description ?? '',
    });
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const url = editing ? `/api/catalog/${editing.id}` : '/api/catalog';
      const method = editing ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setMsg({ type: 'err', text: json.error ?? 'Could not save item' });
        return;
      }
      setModalOpen(false);
      setMsg({ type: 'ok', text: editing ? 'Catalogue item updated.' : 'Catalogue item created.' });
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function toggleArchive(item: CatalogItemDto) {
    setBusy(true);
    try {
      const res = await fetch(`/api/catalog/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !item.isActive }),
      });
      if (res.ok) await refresh();
    } finally {
      setBusy(false);
    }
  }

  const fmt = (p: string) => formatNpr(BigInt(p), { grouping: numberFormat });

  return (
    <div className="mx-auto max-w-[1280px] space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            Products &amp; Services
          </h1>
          <p className="mt-0.5 text-[13px] text-[var(--dx-text-secondary)]">
            Reusable catalogue items populate draft invoices without altering historical snapshots.
          </p>
        </div>
        {canManage && (
          <Button onClick={openNew}>
            <Plus className="h-4 w-4" />
            <span>New item</span>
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
        <CardHeader className="flex-wrap gap-3">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[var(--dx-text-muted)]" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                void refresh(showArchived, e.target.value);
              }}
              placeholder="Search name, SKU, or category..."
              className="pl-8"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-[12.5px] text-[var(--dx-text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => {
                setShowArchived(e.target.checked);
                void refresh(e.target.checked, search);
              }}
              className="h-3.5 w-3.5 accent-[var(--dx-brand)]"
            />
            Show archived
          </label>
        </CardHeader>

        {/* Mobile cards */}
        <div className="sm:hidden divide-y divide-[var(--dx-border)]">
          {items.length === 0 ? (
            <div className="px-4 py-10 text-center text-[13px] text-[var(--dx-text-secondary)]">
              No catalogue items found.
            </div>
          ) : (
            items.map((item) => (
              <div key={item.id} className="px-4 py-3 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-semibold text-[var(--dx-navy)]">{item.name}</div>
                    <div className="text-[11.5px] text-[var(--dx-text-secondary)]">
                      {item.category} &middot; {item.unit} {item.sku ? `· ${item.sku}` : ''}
                    </div>
                  </div>
                  <div className="text-right tabular-nums text-[13px] font-semibold text-[var(--dx-navy)]">
                    {fmt(item.sellingPricePaisa)}
                  </div>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <Badge tone={item.taxClass === 'TAXABLE_13' ? 'success' : 'neutral'}>
                    {item.taxClass === 'TAXABLE_13' ? 'VAT 13%' : item.taxClass}
                  </Badge>
                  {canManage && (
                    <div className="flex gap-1.5">
                      <Button variant="outline" size="sm" onClick={() => openEdit(item)}>
                        Edit
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop / Tablet table */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--dx-text-secondary)]">
              <tr>
                <th className="px-4 py-2.5">Item</th>
                <th className="px-4 py-2.5">SKU</th>
                <th className="px-4 py-2.5">Category</th>
                <th className="px-4 py-2.5">Unit</th>
                <th className="px-4 py-2.5">Tax</th>
                <th className="px-4 py-2.5 text-right">Selling (NPR)</th>
                <th className="px-4 py-2.5 text-right">Cost (NPR)</th>
                <th className="px-4 py-2.5">Status</th>
                {canManage && <th className="px-4 py-2.5 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--dx-border)]">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-[var(--dx-text-secondary)]">
                    No catalogue items found.
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.id} className="hover:bg-[var(--dx-surface-muted)]/60">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-[var(--dx-navy)]">{item.name}</div>
                      {item.description && (
                        <div className="text-[11.5px] text-[var(--dx-text-secondary)] truncate max-w-xs">
                          {item.description}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[12px] text-[var(--dx-text-secondary)]">
                      {item.sku ?? '—'}
                    </td>
                    <td className="px-4 py-2.5 text-[var(--dx-text-secondary)]">{item.category}</td>
                    <td className="px-4 py-2.5">{item.unit}</td>
                    <td className="px-4 py-2.5">
                      <Badge tone={item.taxClass === 'TAXABLE_13' ? 'success' : 'neutral'}>
                        {item.taxClass === 'TAXABLE_13' ? 'VAT 13%' : item.taxClass === 'EXEMPT' ? 'Exempt' : 'Non-VAT'}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-medium text-[var(--dx-navy)]">
                      {fmt(item.sellingPricePaisa)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[var(--dx-text-secondary)]">
                      {item.purchaseCostPaisa !== null ? fmt(item.purchaseCostPaisa) : '—'}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge tone={item.isActive ? 'success' : 'neutral'}>
                        {item.isActive ? 'Active' : 'Archived'}
                      </Badge>
                    </td>
                    {canManage && (
                      <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1">
                        <Button variant="ghost" size="icon" onClick={() => openEdit(item)} title="Edit item">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={busy}
                          onClick={() => toggleArchive(item)}
                          title={item.isActive ? 'Archive item' : 'Restore item'}
                        >
                          {item.isActive ? (
                            <Archive className="h-3.5 w-3.5 text-[var(--dx-text-secondary)]" />
                          ) : (
                            <RotateCcw className="h-3.5 w-3.5 text-[var(--dx-brand)]" />
                          )}
                        </Button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b40]/45 p-4">
          <Card className="w-full max-w-lg shadow-xl">
            <CardHeader>
              <CardTitle>{editing ? 'Edit Catalogue Item' : 'New Catalogue Item'}</CardTitle>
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
              <form onSubmit={handleSave} className="space-y-3.5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1 sm:col-span-2">
                    <Label htmlFor="catName">Name *</Label>
                    <Input
                      id="catName"
                      required
                      value={form.name}
                      onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="catSku">SKU / Code</Label>
                    <Input
                      id="catSku"
                      value={form.sku}
                      onChange={(e) => setForm((f) => ({ ...f, sku: e.target.value }))}
                      className="font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="catCategory">Category</Label>
                    <Input
                      id="catCategory"
                      required
                      value={form.category}
                      onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="catType">Type</Label>
                    <SelectNative
                      id="catType"
                      value={form.itemType}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          itemType: e.target.value as CatalogItemDto['itemType'],
                        }))
                      }
                    >
                      <option value="SERVICE">Service</option>
                      <option value="PRODUCT">Product</option>
                      <option value="PACKAGE">Package</option>
                      <option value="ADDON">Add-on</option>
                    </SelectNative>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="catUnit">Unit</Label>
                    <SelectNative
                      id="catUnit"
                      value={form.unit}
                      onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
                    >
                      {UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </SelectNative>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="catSell">Selling Price (NPR) *</Label>
                    <Input
                      id="catSell"
                      required
                      inputMode="decimal"
                      value={form.sellingPrice}
                      onChange={(e) => setForm((f) => ({ ...f, sellingPrice: e.target.value }))}
                      placeholder="1200.00"
                      className="tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="catCost">Purchase Cost (optional)</Label>
                    <Input
                      id="catCost"
                      inputMode="decimal"
                      value={form.purchaseCost}
                      onChange={(e) => setForm((f) => ({ ...f, purchaseCost: e.target.value }))}
                      className="tabular-nums"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label htmlFor="catTax">Tax Classification</Label>
                    <SelectNative
                      id="catTax"
                      value={form.taxClass}
                      onChange={(e) => setForm((f) => ({ ...f, taxClass: e.target.value as TaxClass }))}
                    >
                      <option value="TAXABLE_13">Taxable (VAT 13%)</option>
                      <option value="EXEMPT">VAT Exempt</option>
                      <option value="NON_VAT">Non-VAT</option>
                    </SelectNative>
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label htmlFor="catDesc">Description</Label>
                    <Input
                      id="catDesc"
                      value={form.description}
                      onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={busy}>
                    {busy ? 'Saving...' : 'Save item'}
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
