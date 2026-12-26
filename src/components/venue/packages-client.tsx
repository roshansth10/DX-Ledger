'use client';

import * as React from 'react';
import { Plus, X, History } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, SelectNative } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatNpr, type NumberGrouping } from '@/lib/money';

interface MenuItemDto {
  id: string;
  name: string;
  category: string;
  description: string | null;
  isVeg: boolean;
  estimatedCostPaisa?: string | null;
}

interface PackageDto {
  id: string;
  code: string;
  tier: string;
  name: string;
  description: string | null;
  currentVersionNo: number;
  currentVersion: {
    id: string;
    versionNo: number;
    perPlatePricePaisa: string;
    minGuests: number;
    includedServices: string[];
    effectiveFrom: string;
    includedMenuSnapshot: Array<{ name?: string; category?: string; isVeg?: boolean }>;
  } | null;
}

export function PackagesClient({
  initialPackages,
  initialMenuItems,
  todayAd,
  numberFormat,
}: {
  initialPackages: PackageDto[];
  initialMenuItems: MenuItemDto[];
  todayAd: string;
  numberFormat: NumberGrouping;
}) {
  const [tab, setTab] = React.useState<'packages' | 'menu'>('packages');
  const [packages, setPackages] = React.useState(initialPackages);
  const [menuItems, setMenuItems] = React.useState(initialMenuItems);
  const [verTarget, setVerTarget] = React.useState<PackageDto | null>(null);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [estGuests, setEstGuests] = React.useState('250');

  const [verForm, setVerForm] = React.useState({ perPlatePrice: '', minGuests: '150', effectiveFrom: todayAd, notes: '' });
  const [menuForm, setMenuForm] = React.useState({ name: '', category: 'VEG_STARTER', isVeg: true, estimatedCost: '' });

  const fmt = (p: string | bigint) => formatNpr(BigInt(p), { grouping: numberFormat });

  async function refresh() {
    const [pRes, mRes] = await Promise.all([fetch('/api/venue/packages'), fetch('/api/venue/menu-items')]);
    if (pRes.ok) {
      const pj = (await pRes.json()) as { packages: PackageDto[] };
      setPackages(pj.packages);
    }
    if (mRes.ok) {
      const mj = (await mRes.json()) as { items: MenuItemDto[] };
      setMenuItems(mj.items);
    }
  }

  async function handleNewVersion(e: React.FormEvent) {
    e.preventDefault();
    if (!verTarget) return;
    const res = await fetch(`/api/venue/packages/${verTarget.id}/versions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        perPlatePrice: verForm.perPlatePrice,
        minGuests: Number(verForm.minGuests),
        effectiveFrom: verForm.effectiveFrom,
        notes: verForm.notes || null,
      }),
    });
    if (res.ok) {
      setVerTarget(null);
      await refresh();
    }
  }

  async function handleAddMenuItem(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/venue/menu-items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...menuForm,
        estimatedCost: menuForm.estimatedCost || undefined,
      }),
    });
    if (res.ok) {
      setMenuOpen(false);
      setMenuForm({ name: '', category: 'VEG_STARTER', isVeg: true, estimatedCost: '' });
      await refresh();
    }
  }

  const guestsNum = Math.max(1, Number(estGuests) || 1);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            Menus &amp; Versioned Packages
          </h1>
          <p className="text-[13px] text-[var(--dx-text-secondary)]">
            Price updates create a new version so historical confirmed bookings keep their original package snapshots.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-[6px] border border-[var(--dx-border)] overflow-hidden text-[12.5px]">
            <button
              type="button"
              onClick={() => setTab('packages')}
              className={`px-3 h-9 font-medium cursor-pointer ${tab === 'packages' ? 'bg-[var(--dx-brand)] text-white' : 'bg-[var(--dx-surface)] text-[var(--dx-navy)]'}`}
            >
              Packages
            </button>
            <button
              type="button"
              onClick={() => setTab('menu')}
              className={`px-3 h-9 font-medium cursor-pointer ${tab === 'menu' ? 'bg-[var(--dx-brand)] text-white' : 'bg-[var(--dx-surface)] text-[var(--dx-navy)]'}`}
            >
              Menu Items ({menuItems.length})
            </button>
          </div>
          {tab === 'menu' && (
            <Button onClick={() => setMenuOpen(true)}>
              <Plus className="h-4 w-4" /> Add menu item
            </Button>
          )}
        </div>
      </div>

      {tab === 'packages' ? (
        <div className="space-y-4">
          <Card>
            <CardContent className="flex flex-wrap items-center gap-3 p-3.5 text-[13px]">
              <Label htmlFor="estGuests">Instant estimator guest count:</Label>
              <Input
                id="estGuests"
                type="number"
                min={1}
                value={estGuests}
                onChange={(e) => setEstGuests(e.target.value)}
                className="w-28 text-right tabular-nums h-8"
              />
              <span className="text-[12px] text-[var(--dx-text-secondary)]">
                Prices below reflect minimum guarantee rules (estimates only, excl. 13% VAT).
              </span>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {packages.map((p) => {
              const cur = p.currentVersion;
              const billable = cur ? Math.max(guestsNum, cur.minGuests) : guestsNum;
              const estTotal = cur ? BigInt(billable) * BigInt(cur.perPlatePricePaisa) : 0n;
              return (
                <Card key={p.id}>
                  <CardHeader>
                    <div>
                      <div className="flex items-center gap-2">
                        <CardTitle>{p.name}</CardTitle>
                        <Badge tone={p.tier === 'PLATINUM' ? 'info' : p.tier === 'GOLD' ? 'warning' : 'neutral'}>
                          {p.tier}
                        </Badge>
                      </div>
                      <div className="text-[11px] font-mono text-[var(--dx-text-muted)] mt-0.5">
                        {p.code} · v{p.currentVersionNo}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setVerTarget(p);
                        setVerForm({
                          perPlatePrice: cur ? (BigInt(cur.perPlatePricePaisa) / 100n).toString() : '1200',
                          minGuests: String(cur?.minGuests ?? 150),
                          effectiveFrom: todayAd,
                          notes: '',
                        });
                      }}
                    >
                      <History className="h-3.5 w-3.5" /> New version
                    </Button>
                  </CardHeader>
                  <CardContent className="space-y-3 text-[12.5px]">
                    {p.description && <p className="text-[var(--dx-text-secondary)]">{p.description}</p>}
                    {cur && (
                      <div className="rounded-[6px] bg-[var(--dx-surface-muted)] p-3 space-y-1 tabular-nums">
                        <div className="flex justify-between">
                          <span className="text-[var(--dx-text-secondary)]">Per-plate rate</span>
                          <span className="font-bold text-[var(--dx-navy)]">Rs. {fmt(cur.perPlatePricePaisa)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[var(--dx-text-secondary)]">Min guests</span>
                          <span>{cur.minGuests}</span>
                        </div>
                        <div className="flex justify-between border-t border-[var(--dx-border)] pt-1.5 text-[var(--dx-brand)] font-semibold">
                          <span>Estimate ({billable} pax)</span>
                          <span>Rs. {fmt(estTotal)}</span>
                        </div>
                      </div>
                    )}
                    {cur?.includedServices?.length ? (
                      <div className="flex flex-wrap gap-1">
                        {cur.includedServices.map((s) => (
                          <Badge key={s} tone="success">{s}</Badge>
                        ))}
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      ) : (
        <Card>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-[13px]">
              <thead className="border-b border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--dx-text-secondary)]">
                <tr>
                  <th className="px-4 py-2.5">Dish / Item</th>
                  <th className="px-4 py-2.5">Category</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5 text-right">Est. Cost (NPR)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dx-border)]">
                {menuItems.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-2.5 font-medium text-[var(--dx-navy)]">{m.name}</td>
                    <td className="px-4 py-2.5 text-[var(--dx-text-secondary)]">{m.category.replaceAll('_', ' ')}</td>
                    <td className="px-4 py-2.5">
                      <Badge tone={m.isVeg ? 'success' : 'danger'}>{m.isVeg ? 'Veg' : 'Non-Veg'}</Badge>
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {m.estimatedCostPaisa ? fmt(m.estimatedCostPaisa) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {verTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b40]/45 p-4">
          <Card className="w-full max-w-md shadow-xl">
            <CardHeader>
              <CardTitle>New Version — {verTarget.name}</CardTitle>
              <button type="button" onClick={() => setVerTarget(null)}><X className="h-4 w-4" /></button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleNewVersion} className="space-y-3">
                <div className="space-y-1">
                  <Label>Per-plate price (NPR) *</Label>
                  <Input required value={verForm.perPlatePrice} onChange={(e) => setVerForm((f) => ({ ...f, perPlatePrice: e.target.value }))} className="text-right tabular-nums" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label>Min guests</Label>
                    <Input type="number" required value={verForm.minGuests} onChange={(e) => setVerForm((f) => ({ ...f, minGuests: e.target.value }))} />
                  </div>
                  <div className="space-y-1">
                    <Label>Effective from</Label>
                    <Input type="date" required value={verForm.effectiveFrom} onChange={(e) => setVerForm((f) => ({ ...f, effectiveFrom: e.target.value }))} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label>Version notes</Label>
                  <Input value={verForm.notes} onChange={(e) => setVerForm((f) => ({ ...f, notes: e.target.value }))} placeholder="Seasonal adjustment" />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setVerTarget(null)}>Cancel</Button>
                  <Button type="submit">Publish v{verTarget.currentVersionNo + 1}</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {menuOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b40]/45 p-4">
          <Card className="w-full max-w-md shadow-xl">
            <CardHeader>
              <CardTitle>Add Menu Item</CardTitle>
              <button type="button" onClick={() => setMenuOpen(false)}><X className="h-4 w-4" /></button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAddMenuItem} className="space-y-3">
                <div className="space-y-1">
                  <Label>Name *</Label>
                  <Input required value={menuForm.name} onChange={(e) => setMenuForm((f) => ({ ...f, name: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label>Category</Label>
                  <SelectNative value={menuForm.category} onChange={(e) => setMenuForm((f) => ({ ...f, category: e.target.value }))}>
                    {['WELCOME_DRINK', 'VEG_STARTER', 'NON_VEG_STARTER', 'MAIN_COURSE', 'RICE_BREAD', 'SALAD', 'DESSERT', 'BEVERAGE', 'LIVE_COUNTER', 'CUSTOM'].map((c) => (
                      <option key={c} value={c}>{c.replaceAll('_', ' ')}</option>
                    ))}
                  </SelectNative>
                </div>
                <div className="grid grid-cols-2 gap-2 items-end">
                  <label className="flex items-center gap-2 text-[13px] pb-2">
                    <input type="checkbox" checked={menuForm.isVeg} onChange={(e) => setMenuForm((f) => ({ ...f, isVeg: e.target.checked }))} className="accent-[var(--dx-brand)]" />
                    Vegetarian
                  </label>
                  <div className="space-y-1">
                    <Label>Est. cost (NPR)</Label>
                    <Input value={menuForm.estimatedCost} onChange={(e) => setMenuForm((f) => ({ ...f, estimatedCost: e.target.value }))} className="text-right tabular-nums" />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setMenuOpen(false)}>Cancel</Button>
                  <Button type="submit">Add item</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
