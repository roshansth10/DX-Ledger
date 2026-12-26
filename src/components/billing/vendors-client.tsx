'use client';

import * as React from 'react';
import { Plus, Search, Archive, Pencil, X, Building2, AlertCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatNpr, type NumberGrouping } from '@/lib/money';
import type { VendorListRowDto } from '@/modules/billing/vendors';

export function VendorsClient({
  initialVendors,
  numberFormat,
}: {
  initialVendors: VendorListRowDto[];
  numberFormat: NumberGrouping;
}) {
  const [vendors, setVendors] = React.useState(initialVendors);
  const [search, setSearch] = React.useState('');
  const [showArchived, setShowArchived] = React.useState(false);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<VendorListRowDto | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [form, setForm] = React.useState({
    code: '',
    name: '',
    contactPerson: '',
    phone: '',
    email: '',
    address: '',
    panVatNumber: '',
    paymentTermsDays: '15',
    notes: '',
  });

  const fmt = (p: string | bigint) => formatNpr(BigInt(p), { grouping: numberFormat });

  async function refresh(nextSearch = search, incArchived = showArchived) {
    const qs = new URLSearchParams();
    if (nextSearch.trim()) qs.set('search', nextSearch.trim());
    if (incArchived) qs.set('includeArchived', 'true');
    const res = await fetch(`/api/vendors?${qs.toString()}`);
    if (res.ok) {
      const json = (await res.json()) as { vendors: VendorListRowDto[] };
      setVendors(json.vendors);
    }
  }

  function openNew() {
    setEditing(null);
    setError(null);
    setForm({
      code: '',
      name: '',
      contactPerson: '',
      phone: '',
      email: '',
      address: '',
      panVatNumber: '',
      paymentTermsDays: '15',
      notes: '',
    });
    setModalOpen(true);
  }

  function openEdit(v: VendorListRowDto) {
    setEditing(v);
    setError(null);
    setForm({
      code: v.code ?? '',
      name: v.name,
      contactPerson: v.contactPerson ?? '',
      phone: v.phone ?? '',
      email: v.email ?? '',
      address: v.address ?? '',
      panVatNumber: v.panVatNumber ?? '',
      paymentTermsDays: String(v.paymentTermsDays),
      notes: v.notes ?? '',
    });
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const payload = {
        ...form,
        paymentTermsDays: Number(form.paymentTermsDays || 15),
      };
      const url = editing ? `/api/vendors/${editing.id}` : '/api/vendors';
      const method = editing ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Failed to save vendor.');
        return;
      }
      setModalOpen(false);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleArchive(v: VendorListRowDto) {
    const res = await fetch(`/api/vendors/${v.id}`, { method: 'DELETE' });
    if (res.ok) await refresh();
  }

  const totalPayable = vendors.reduce((s, v) => s + BigInt(v.payableBalancePaisa), 0n);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            Vendors &amp; Suppliers
          </h1>
          <p className="text-[13px] text-[var(--dx-text-secondary)]">
            Supplier directory, PAN/VAT records, purchase history, and outstanding payables.
          </p>
        </div>
        <Button onClick={openNew}>
          <Plus className="h-4 w-4" /> Add vendor
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card>
          <CardContent className="p-4">
            <div className="text-[12px] text-[var(--dx-text-secondary)]">Active vendors</div>
            <div className="mt-1 text-[20px] font-semibold text-[var(--dx-navy)] tabular-nums">
              {vendors.filter((v) => v.isActive).length}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-[12px] text-[var(--dx-text-secondary)]">Total purchased</div>
            <div className="mt-1 text-[20px] font-semibold text-[var(--dx-navy)] tabular-nums">
              Rs. {fmt(vendors.reduce((s, v) => s + BigInt(v.totalPurchasedPaisa), 0n))}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-[12px] text-[var(--dx-text-secondary)]">Outstanding payables</div>
            <div className="mt-1 text-[20px] font-semibold text-[var(--dx-danger)] tabular-nums">
              Rs. {fmt(totalPayable)}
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
                void refresh(e.target.value, showArchived);
              }}
              placeholder="Search name, code, phone or PAN..."
              className="pl-8"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-[12.5px] text-[var(--dx-text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => {
                setShowArchived(e.target.checked);
                void refresh(search, e.target.checked);
              }}
              className="accent-[var(--dx-brand)]"
            />
            Show archived
          </label>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          {vendors.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <Building2 className="h-8 w-8 text-[var(--dx-text-muted)] mb-2" />
              <p className="text-[13px] text-[var(--dx-text-secondary)]">No vendors match your search.</p>
            </div>
          ) : (
            <table className="w-full min-w-[780px] text-left text-[13px]">
              <thead className="border-y border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--dx-text-secondary)]">
                <tr>
                  <th className="px-4 py-2.5">Vendor</th>
                  <th className="px-4 py-2.5">Contact</th>
                  <th className="px-4 py-2.5">PAN / VAT</th>
                  <th className="px-4 py-2.5 text-right">Purchased (NPR)</th>
                  <th className="px-4 py-2.5 text-right">Paid (NPR)</th>
                  <th className="px-4 py-2.5 text-right">Payable (NPR)</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dx-border)]">
                {vendors.map((v) => (
                  <tr key={v.id} className="hover:bg-[var(--dx-surface-muted)]/60">
                    <td className="px-4 py-3">
                      <div className="font-medium text-[var(--dx-navy)]">{v.name}</div>
                      <div className="text-[11.5px] text-[var(--dx-text-secondary)]">
                        {[v.code, v.address].filter(Boolean).join(' · ') || '—'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-[var(--dx-text-secondary)]">
                      <div>{v.contactPerson ?? '—'}</div>
                      <div className="text-[11.5px]">{v.phone ?? ''}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[12px] text-[var(--dx-navy)]">
                      {v.panVatNumber ?? '—'}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-[var(--dx-navy)]">
                      {fmt(v.totalPurchasedPaisa)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-[var(--dx-text-secondary)]">
                      {fmt(v.totalPaidPaisa)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums font-semibold text-[var(--dx-navy)]">
                      {fmt(v.payableBalancePaisa)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={v.isActive ? 'success' : 'neutral'}>
                        {v.isActive ? 'Active' : 'Archived'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button size="sm" variant="ghost" onClick={() => openEdit(v)} title="Edit vendor">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        {v.isActive && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void handleArchive(v)}
                            title="Archive vendor"
                          >
                            <Archive className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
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
              <CardTitle>{editing ? 'Edit vendor' : 'Add vendor'}</CardTitle>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-[6px] p-1 text-[var(--dx-text-secondary)] hover:bg-[var(--dx-surface-muted)]"
              >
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
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="vName">Vendor name *</Label>
                  <Input
                    id="vName"
                    required
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="vCode">Code</Label>
                  <Input
                    id="vCode"
                    value={form.code}
                    onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
                    placeholder="V-004"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="vPan">PAN / VAT</Label>
                  <Input
                    id="vPan"
                    value={form.panVatNumber}
                    onChange={(e) => setForm((f) => ({ ...f, panVatNumber: e.target.value }))}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="vContact">Contact person</Label>
                  <Input
                    id="vContact"
                    value={form.contactPerson}
                    onChange={(e) => setForm((f) => ({ ...f, contactPerson: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="vPhone">Phone</Label>
                  <Input
                    id="vPhone"
                    value={form.phone}
                    onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="vEmail">Email</Label>
                  <Input
                    id="vEmail"
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="vTerms">Terms (days)</Label>
                  <Input
                    id="vTerms"
                    type="number"
                    min={0}
                    max={365}
                    value={form.paymentTermsDays}
                    onChange={(e) => setForm((f) => ({ ...f, paymentTermsDays: e.target.value }))}
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="vAddr">Address</Label>
                  <Input
                    id="vAddr"
                    value={form.address}
                    onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2 sm:col-span-2">
                  <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={busy}>
                    {busy ? 'Saving...' : 'Save vendor'}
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
