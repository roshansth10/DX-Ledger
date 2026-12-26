'use client';

import * as React from 'react';
import { Plus, Archive, Clock, X, AlertCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, SelectNative } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatNpr, type NumberGrouping } from '@/lib/money';
import type { HallDto } from '@/modules/venue/halls';

interface ShiftRow {
  id: string;
  branchId: string;
  code: string;
  label: string;
  startTime: string;
  endTime: string;
  spansNextDay: boolean;
}

export function HallsClient({
  initialHalls,
  initialShifts,
  branches,
  numberFormat,
}: {
  initialHalls: HallDto[];
  initialShifts: ShiftRow[];
  branches: Array<{ id: string; name: string }>;
  numberFormat: NumberGrouping;
}) {
  const [halls, setHalls] = React.useState(initialHalls);
  const [shifts, setShifts] = React.useState(initialShifts);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [shiftModalOpen, setShiftModalOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const [form, setForm] = React.useState({
    branchId: branches[0]?.id ?? '',
    code: '',
    name: '',
    description: '',
    minCapacity: '50',
    maxCapacity: '300',
    baseRent: '75000',
    defaultPerPlate: '1200',
    acCharge: '15000',
    generatorCharge: '10000',
    parkingInfo: '',
    setupBufferMinutes: '60',
    cleanupBufferMinutes: '60',
  });

  const [shiftForm, setShiftForm] = React.useState({
    branchId: branches[0]?.id ?? '',
    code: 'NIGHT',
    label: 'Late Night',
    startTime: '20:00',
    endTime: '01:00',
    spansNextDay: true,
  });

  const fmt = (p: string | bigint) => formatNpr(BigInt(p), { grouping: numberFormat });

  async function refresh() {
    const [hRes, sRes] = await Promise.all([fetch('/api/venue/halls'), fetch('/api/venue/shifts')]);
    if (hRes.ok) {
      const hJson = (await hRes.json()) as { halls: HallDto[] };
      setHalls(hJson.halls);
    }
    if (sRes.ok) {
      const sJson = (await sRes.json()) as { shifts: ShiftRow[] };
      setShifts(sJson.shifts);
    }
  }

  async function handleCreateHall(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/venue/halls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          minCapacity: Number(form.minCapacity),
          maxCapacity: Number(form.maxCapacity),
          setupBufferMinutes: Number(form.setupBufferMinutes),
          cleanupBufferMinutes: Number(form.cleanupBufferMinutes),
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Failed to add hall');
        return;
      }
      setModalOpen(false);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveShift(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/venue/shifts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(shiftForm),
    });
    if (res.ok) {
      setShiftModalOpen(false);
      await refresh();
    }
  }

  async function handleArchive(id: string) {
    const res = await fetch(`/api/venue/halls/${id}`, { method: 'DELETE' });
    if (res.ok) await refresh();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            Halls &amp; Shift Configuration
          </h1>
          <p className="text-[13px] text-[var(--dx-text-secondary)]">
            Manage multi-branch banquet halls, capacities, setup/cleanup buffers, rates, and branch shifts.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outlineBrand" onClick={() => setShiftModalOpen(true)}>
            <Clock className="h-4 w-4" /> Configure shift
          </Button>
          <Button onClick={() => { setError(null); setModalOpen(true); }}>
            <Plus className="h-4 w-4" /> Add hall
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {halls.map((h) => (
          <Card key={h.id}>
            <CardHeader>
              <div>
                <div className="flex items-center gap-2">
                  <CardTitle>{h.name}</CardTitle>
                  <Badge tone={h.isActive ? 'success' : 'neutral'}>{h.code}</Badge>
                </div>
                <p className="text-[11.5px] text-[var(--dx-text-secondary)] mt-0.5">{h.branchName}</p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => void handleArchive(h.id)} title="Archive hall">
                <Archive className="h-3.5 w-3.5" />
              </Button>
            </CardHeader>
            <CardContent className="space-y-3 text-[12.5px]">
              {h.description && <p className="text-[var(--dx-text-secondary)]">{h.description}</p>}
              <div className="grid grid-cols-2 gap-2 rounded-[6px] bg-[var(--dx-surface-muted)] p-2.5">
                <div>
                  <div className="text-[10.5px] uppercase text-[var(--dx-text-muted)]">Capacity</div>
                  <div className="font-semibold text-[var(--dx-navy)] tabular-nums">
                    {h.minCapacity}–{h.maxCapacity} guests
                  </div>
                </div>
                <div>
                  <div className="text-[10.5px] uppercase text-[var(--dx-text-muted)]">Buffers</div>
                  <div className="font-semibold text-[var(--dx-navy)] tabular-nums">
                    {h.setupBufferMinutes}m / {h.cleanupBufferMinutes}m
                  </div>
                </div>
                <div>
                  <div className="text-[10.5px] uppercase text-[var(--dx-text-muted)]">Base Rent</div>
                  <div className="font-semibold text-[var(--dx-navy)] tabular-nums">Rs. {fmt(h.baseRentPaisa)}</div>
                </div>
                <div>
                  <div className="text-[10.5px] uppercase text-[var(--dx-text-muted)]">Per Plate</div>
                  <div className="font-semibold text-[var(--dx-navy)] tabular-nums">Rs. {fmt(h.defaultPerPlatePaisa)}</div>
                </div>
              </div>
              {h.facilities.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {h.facilities.map((f) => (
                    <Badge key={f} tone="neutral">{f}</Badge>
                  ))}
                </div>
              )}
              {h.parkingInfo && (
                <div className="text-[11.5px] text-[var(--dx-text-secondary)]">{h.parkingInfo}</div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Configured Shifts ({shifts.length})</CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full min-w-[540px] text-left text-[13px]">
            <thead className="border-y border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--dx-text-secondary)]">
              <tr>
                <th className="px-4 py-2">Code</th>
                <th className="px-4 py-2">Label</th>
                <th className="px-4 py-2">Start (NPT)</th>
                <th className="px-4 py-2">End (NPT)</th>
                <th className="px-4 py-2">Overnight</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--dx-border)] tabular-nums">
              {shifts.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-2 font-mono font-medium text-[var(--dx-navy)]">{s.code}</td>
                  <td className="px-4 py-2">{s.label}</td>
                  <td className="px-4 py-2">{s.startTime}</td>
                  <td className="px-4 py-2">{s.endTime}</td>
                  <td className="px-4 py-2">{s.spansNextDay ? 'Yes (+1 day)' : 'No'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b40]/45 p-4">
          <Card className="w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-xl">
            <CardHeader>
              <CardTitle>Add hall</CardTitle>
              <button type="button" onClick={() => setModalOpen(false)}><X className="h-4 w-4" /></button>
            </CardHeader>
            <CardContent>
              {error && (
                <div className="mb-3 flex items-center gap-2 rounded-[6px] border border-[var(--dx-danger-border)] bg-[var(--dx-danger-soft)] px-3 py-2 text-[12.5px] text-[var(--dx-danger)]">
                  <AlertCircle className="h-4 w-4" /> <span>{error}</span>
                </div>
              )}
              <form onSubmit={handleCreateHall} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1 sm:col-span-2">
                  <Label>Branch</Label>
                  <SelectNative value={form.branchId} onChange={(e) => setForm((f) => ({ ...f, branchId: e.target.value }))}>
                    {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </SelectNative>
                </div>
                <div className="space-y-1">
                  <Label>Code *</Label>
                  <Input required value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))} placeholder="HAL-MAIN" />
                </div>
                <div className="space-y-1">
                  <Label>Name *</Label>
                  <Input required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="Main Ballroom" />
                </div>
                <div className="space-y-1">
                  <Label>Min Capacity</Label>
                  <Input type="number" required value={form.minCapacity} onChange={(e) => setForm((f) => ({ ...f, minCapacity: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label>Max Capacity</Label>
                  <Input type="number" required value={form.maxCapacity} onChange={(e) => setForm((f) => ({ ...f, maxCapacity: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label>Base Rent (NPR)</Label>
                  <Input value={form.baseRent} onChange={(e) => setForm((f) => ({ ...f, baseRent: e.target.value }))} className="text-right tabular-nums" />
                </div>
                <div className="space-y-1">
                  <Label>Default Per Plate (NPR)</Label>
                  <Input value={form.defaultPerPlate} onChange={(e) => setForm((f) => ({ ...f, defaultPerPlate: e.target.value }))} className="text-right tabular-nums" />
                </div>
                <div className="space-y-1">
                  <Label>Setup Buffer (min)</Label>
                  <Input type="number" value={form.setupBufferMinutes} onChange={(e) => setForm((f) => ({ ...f, setupBufferMinutes: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label>Cleanup Buffer (min)</Label>
                  <Input type="number" value={form.cleanupBufferMinutes} onChange={(e) => setForm((f) => ({ ...f, cleanupBufferMinutes: e.target.value }))} />
                </div>
                <div className="flex justify-end gap-2 pt-2 sm:col-span-2">
                  <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
                  <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Create hall'}</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {shiftModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b40]/45 p-4">
          <Card className="w-full max-w-md shadow-xl">
            <CardHeader>
              <CardTitle>Configure branch shift</CardTitle>
              <button type="button" onClick={() => setShiftModalOpen(false)}><X className="h-4 w-4" /></button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveShift} className="space-y-3">
                <div className="space-y-1">
                  <Label>Branch</Label>
                  <SelectNative value={shiftForm.branchId} onChange={(e) => setShiftForm((f) => ({ ...f, branchId: e.target.value }))}>
                    {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </SelectNative>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label>Code</Label>
                    <Input required value={shiftForm.code} onChange={(e) => setShiftForm((f) => ({ ...f, code: e.target.value }))} />
                  </div>
                  <div className="space-y-1">
                    <Label>Label</Label>
                    <Input required value={shiftForm.label} onChange={(e) => setShiftForm((f) => ({ ...f, label: e.target.value }))} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label>Start Time</Label>
                    <Input type="time" required value={shiftForm.startTime} onChange={(e) => setShiftForm((f) => ({ ...f, startTime: e.target.value }))} />
                  </div>
                  <div className="space-y-1">
                    <Label>End Time</Label>
                    <Input type="time" required value={shiftForm.endTime} onChange={(e) => setShiftForm((f) => ({ ...f, endTime: e.target.value }))} />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-[12.5px]">
                  <input type="checkbox" checked={shiftForm.spansNextDay} onChange={(e) => setShiftForm((f) => ({ ...f, spansNextDay: e.target.checked }))} className="accent-[var(--dx-brand)]" />
                  Spans past midnight (overnight)
                </label>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setShiftModalOpen(false)}>Cancel</Button>
                  <Button type="submit">Save shift</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
