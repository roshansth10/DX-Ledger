'use client';

import * as React from 'react';
import Link from 'next/link';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, SelectNative } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatNpr, type NumberGrouping } from '@/lib/money';
import type { BookingSummaryDto } from '@/modules/venue/bookings';

export function SettlementClient({
  bookings,
  numberFormat,
}: {
  bookings: BookingSummaryDto[];
  numberFormat: NumberGrouping;
}) {
  const [selectedId, setSelectedId] = React.useState(bookings[0]?.id ?? '');
  const [ws, setWs] = React.useState<{
    reservation: { id: string; bookingCode: string; eventTitle: string; guaranteedGuests: number; actualGuests: number; estimatedTotalPaisa: string; settlementStatus: string };
    agreedPerPlatePaisa: string;
    minGuaranteeGuests: number;
    previouslyInvoicedPaisa: string;
    existingSettlement: { deltaAmountPaisa: string; generatedDocumentId: string | null; status: string } | null;
  } | null>(null);

  const [form, setForm] = React.useState({
    agreedBase: '500000',
    minGuaranteeGuests: '400',
    actualGuests: '400',
    perPlateRate: '1200',
    extraLabel: 'Overtime & Extra Beverages',
    extraAmount: '0',
    approvedDiscount: '0',
  });
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<{ generatedDocumentId: string | null; deltaAmountPaisa: string; replayed?: boolean } | null>(null);
  const [busy, setBusy] = React.useState(false);

  const fmt = (p: string | bigint) => formatNpr(BigInt(p), { grouping: numberFormat });

  const load = React.useCallback(async (id: string) => {
    if (!id) return;
    setError(null);
    setResult(null);
    const res = await fetch(`/api/venue/settlements/${id}`);
    if (res.ok) {
      const json = (await res.json()) as NonNullable<typeof ws>;
      setWs(json);
      setForm((f) => ({
        ...f,
        agreedBase: (BigInt(json.reservation.estimatedTotalPaisa) / 100n).toString(),
        minGuaranteeGuests: String(json.minGuaranteeGuests),
        actualGuests: String(json.reservation.actualGuests),
        perPlateRate: (BigInt(json.agreedPerPlatePaisa) / 100n || 1200n).toString(),
      }));
    }
  }, []);

  React.useEffect(() => {
    if (selectedId) void load(selectedId);
  }, [selectedId, load]);

  async function finalize(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedId) return;
    setError(null);
    setBusy(true);
    try {
      const extraAmt = Number(form.extraAmount || 0);
      const res = await fetch(`/api/venue/settlements/${selectedId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agreedBase: form.agreedBase,
          minGuaranteeGuests: Number(form.minGuaranteeGuests),
          actualGuests: Number(form.actualGuests),
          perPlateRate: form.perPlateRate,
          extraCharges:
            extraAmt > 0
              ? [{ label: form.extraLabel || 'Extra Charges', amount: form.extraAmount, category: 'OTHER' }]
              : [],
          approvedDiscount: form.approvedDiscount || '0',
          idempotencyKey: `settle-${selectedId}-v1`,
        }),
      });
      const json = (await res.json()) as { error?: string; generatedDocumentId: string | null; deltaAmountPaisa: string; replayed?: boolean };
      if (!res.ok) {
        setError(json.error ?? 'Settlement failed.');
        return;
      }
      setResult(json);
      await load(selectedId);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            Final Event Settlement
          </h1>
          <p className="text-[13px] text-[var(--dx-text-secondary)]">
            Calculates actual vs guaranteed guests, extra charges, and generates ONLY the DEMO delta invoice (never edits issued invoices).
          </p>
        </div>
        <SelectNative value={selectedId} onChange={(e) => setSelectedId(e.target.value)} className="w-72">
          {bookings.map((b) => (
            <option key={b.id} value={b.id}>{b.bookingCode} — {b.eventTitle}</option>
          ))}
        </SelectNative>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-[6px] border border-[var(--dx-danger-border)] bg-[var(--dx-danger-soft)] px-3.5 py-2 text-[13px] text-[var(--dx-danger)]">
          <AlertCircle className="h-4 w-4 shrink-0" /> <span>{error}</span>
        </div>
      )}

      {result && (
        <div className="flex items-center justify-between gap-2 rounded-[6px] border border-[#bfe3d0] bg-[var(--dx-brand-soft)] px-3.5 py-2.5 text-[13px] text-[var(--dx-brand)]">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4" />
            <span>
              Settlement finalized. Delta amount: <strong>Rs. {fmt(result.deltaAmountPaisa)}</strong>
            </span>
          </div>
          {result.generatedDocumentId && (
            <Link href={`/invoices/${result.generatedDocumentId}/edit`} className="font-semibold underline">
              Open generated draft invoice
            </Link>
          )}
        </div>
      )}

      {ws && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.2fr_1fr]">
          <Card>
            <CardHeader>
              <CardTitle>{ws.reservation.bookingCode} — {ws.reservation.eventTitle}</CardTitle>
              <Badge tone={ws.reservation.settlementStatus === 'SETTLED' ? 'success' : 'warning'}>
                {ws.reservation.settlementStatus}
              </Badge>
            </CardHeader>
            <CardContent>
              <form onSubmit={finalize} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>Agreed Base (NPR)</Label>
                  <Input value={form.agreedBase} onChange={(e) => setForm((f) => ({ ...f, agreedBase: e.target.value }))} className="text-right tabular-nums" />
                </div>
                <div className="space-y-1">
                  <Label>Per-Plate Rate (NPR)</Label>
                  <Input value={form.perPlateRate} onChange={(e) => setForm((f) => ({ ...f, perPlateRate: e.target.value }))} className="text-right tabular-nums" />
                </div>
                <div className="space-y-1">
                  <Label>Guaranteed Guests (Min)</Label>
                  <Input type="number" value={form.minGuaranteeGuests} onChange={(e) => setForm((f) => ({ ...f, minGuaranteeGuests: e.target.value }))} className="text-right tabular-nums" />
                </div>
                <div className="space-y-1">
                  <Label>Actual Consumed Guests</Label>
                  <Input type="number" value={form.actualGuests} onChange={(e) => setForm((f) => ({ ...f, actualGuests: e.target.value }))} className="text-right tabular-nums" />
                </div>
                <div className="space-y-1">
                  <Label>Extra Charges Label</Label>
                  <Input value={form.extraLabel} onChange={(e) => setForm((f) => ({ ...f, extraLabel: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label>Extra Charges (NPR)</Label>
                  <Input value={form.extraAmount} onChange={(e) => setForm((f) => ({ ...f, extraAmount: e.target.value }))} className="text-right tabular-nums" />
                </div>
                <div className="space-y-1">
                  <Label>Approved Discount (NPR)</Label>
                  <Input value={form.approvedDiscount} onChange={(e) => setForm((f) => ({ ...f, approvedDiscount: e.target.value }))} className="text-right tabular-nums" />
                </div>
                <div className="sm:col-span-2 pt-2">
                  <Button type="submit" disabled={busy || ws.reservation.settlementStatus === 'SETTLED'} className="w-full">
                    {ws.reservation.settlementStatus === 'SETTLED' ? 'Already Settled (Idempotent)' : busy ? 'Finalizing...' : 'Approve & Finalize Settlement (DEMO)'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card className="h-fit">
            <CardHeader><CardTitle>Reconciliation Preview</CardTitle></CardHeader>
            <CardContent className="divide-y divide-[var(--dx-border)] text-[13px] tabular-nums">
              <div className="flex justify-between py-2"><span className="text-[var(--dx-text-secondary)]">Previously Issued (Net CN/DN)</span><span className="font-semibold">Rs. {fmt(ws.previouslyInvoicedPaisa)}</span></div>
              <div className="flex justify-between py-2"><span className="text-[var(--dx-text-secondary)]">Extra Plates</span><span>{Math.max(0, Number(form.actualGuests) - Number(form.minGuaranteeGuests))}</span></div>
              {ws.existingSettlement?.generatedDocumentId && (
                <div className="pt-3">
                  <Link href={`/invoices/${ws.existingSettlement.generatedDocumentId}/edit`} className="text-[var(--dx-brand)] font-medium hover:underline">
                    View settlement draft invoice
                  </Link>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
