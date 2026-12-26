'use client';

import * as React from 'react';
import { CheckCircle2, Lock, AlertCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, SelectNative } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatNpr, type NumberGrouping } from '@/lib/money';
import type { DaybookLiveSummary } from '@/modules/billing/daybook';

interface HistoryItem {
  id: string;
  registerCode: string;
  businessDateBs: string;
  businessDateAd: string;
  openingCashPaisa: string;
  expectedClosingPaisa: string;
  actualClosingPaisa: string | null;
  variancePaisa: string | null;
  status: 'OPEN' | 'CLOSED' | 'APPROVED';
}

export function DaybookClient({
  initialSummary,
  initialHistory,
  branches,
  numberFormat,
  canApprove,
}: {
  initialSummary: DaybookLiveSummary | null;
  initialHistory: HistoryItem[];
  branches: Array<{ id: string; name: string }>;
  numberFormat: NumberGrouping;
  canApprove: boolean;
}) {
  const [branchId, setBranchId] = React.useState(branches[0]?.id ?? '');
  const [dateAd, setDateAd] = React.useState(initialSummary?.businessDateAd ?? '');
  const [summary, setSummary] = React.useState(initialSummary);
  const [history, setHistory] = React.useState(initialHistory);
  const [actualClosing, setActualClosing] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const fmt = (p: string | bigint) => formatNpr(BigInt(p), { grouping: numberFormat });

  async function load(nextBranch = branchId, nextDate = dateAd) {
    if (!nextBranch || !nextDate) return;
    setError(null);
    const res = await fetch(
      `/api/daybook?branchId=${encodeURIComponent(nextBranch)}&dateAd=${encodeURIComponent(nextDate)}`,
    );
    if (res.ok) {
      const json = (await res.json()) as {
        summary: DaybookLiveSummary;
        history: HistoryItem[];
      };
      setSummary(json.summary);
      setHistory(json.history);
    }
  }

  async function handleClose(e: React.FormEvent) {
    e.preventDefault();
    if (!summary) return;
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/daybook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branchId,
          businessDateAd: dateAd,
          actualClosing,
          notes: notes || null,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Failed to close daybook.');
        return;
      }
      setActualClosing('');
      setNotes('');
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function handleApprove(sessionId: string) {
    const res = await fetch(`/api/daybook/${sessionId}/approve`, { method: 'POST' });
    if (res.ok) await load();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
            Daybook &amp; Cash Drawer Closing
          </h1>
          <p className="text-[13px] text-[var(--dx-text-secondary)]">
            Transaction-derived daily cash movement. Non-cash methods are shown separately and cannot alter drawer cash.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <SelectNative
            value={branchId}
            onChange={(e) => {
              setBranchId(e.target.value);
              void load(e.target.value, dateAd);
            }}
            className="w-44"
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </SelectNative>
          <Input
            type="date"
            value={dateAd}
            onChange={(e) => {
              setDateAd(e.target.value);
              void load(branchId, e.target.value);
            }}
            className="w-40"
          />
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-[6px] border border-[var(--dx-danger-border)] bg-[var(--dx-danger-soft)] px-3.5 py-2 text-[13px] text-[var(--dx-danger)]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {summary && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.2fr_1fr]">
          <Card>
            <CardHeader>
              <CardTitle>Cash drawer — {summary.businessDateBs} ({summary.businessDateAd})</CardTitle>
              <Badge
                tone={
                  summary.existingSession?.status === 'APPROVED'
                    ? 'success'
                    : summary.existingSession?.status === 'CLOSED'
                      ? 'info'
                      : 'neutral'
                }
              >
                {summary.existingSession?.status ?? 'OPEN'}
              </Badge>
            </CardHeader>
            <CardContent className="divide-y divide-[var(--dx-border)] text-[13px]">
              <Row label="Opening cash balance" value={fmt(summary.openingCashPaisa)} />
              <Row label="+ Cash sales receipts" value={fmt(summary.cashSalesPaisa)} positive />
              <Row label="+ Customer cash advances" value={fmt(summary.cashAdvancesPaisa)} positive />
              <Row label="+ Security deposits (cash)" value={fmt(summary.otherCashInPaisa)} positive />
              <Row label="− Cash expenses" value={fmt(summary.cashExpensesPaisa)} negative />
              <Row label="− Cash refunds" value={fmt(summary.cashRefundsPaisa)} negative />
              <Row label="− Vendor cash payments" value={fmt(summary.vendorCashPaisa)} negative />
              <div className="flex items-center justify-between pt-3 text-[15px] font-bold text-[var(--dx-navy)] tabular-nums">
                <span>Expected closing balance</span>
                <span>Rs. {fmt(summary.expectedClosingPaisa)}</span>
              </div>
              {summary.existingSession?.actualClosingPaisa !== null &&
                summary.existingSession?.actualClosingPaisa !== undefined && (
                  <div className="mt-3 pt-3 space-y-1.5">
                    <Row label="Actual counted cash" value={`Rs. ${fmt(summary.existingSession.actualClosingPaisa)}`} />
                    <Row
                      label="Variance"
                      value={`Rs. ${fmt(summary.existingSession.variancePaisa ?? '0')}`}
                      negative={BigInt(summary.existingSession.variancePaisa ?? '0') < 0n}
                      positive={BigInt(summary.existingSession.variancePaisa ?? '0') > 0n}
                    />
                  </div>
                )}
            </CardContent>
          </Card>

          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>Close register</CardTitle>
              </CardHeader>
              <CardContent>
                {summary.existingSession ? (
                  <div className="space-y-3 text-[13px] text-[var(--dx-text-secondary)]">
                    <div className="flex items-center gap-2 text-[var(--dx-navy)] font-medium">
                      <Lock className="h-4 w-4 text-[var(--dx-brand)]" />
                      Register is {summary.existingSession.status} for this date.
                    </div>
                    {summary.existingSession.notes && <p>{summary.existingSession.notes}</p>}
                    {canApprove && summary.existingSession.status === 'CLOSED' && (
                      <Button onClick={() => void handleApprove(summary.existingSession!.id)}>
                        <CheckCircle2 className="h-4 w-4" /> Approve closing
                      </Button>
                    )}
                  </div>
                ) : (
                  <form onSubmit={handleClose} className="space-y-3">
                    <div className="space-y-1">
                      <Label htmlFor="dbActual">Actual counted cash (NPR) *</Label>
                      <Input
                        id="dbActual"
                        required
                        inputMode="decimal"
                        className="text-right tabular-nums"
                        placeholder={(BigInt(summary.expectedClosingPaisa) / 100n).toString()}
                        value={actualClosing}
                        onChange={(e) => setActualClosing(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="dbNotes">Closing notes</Label>
                      <Input
                        id="dbNotes"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Shift handover note or variance explanation"
                      />
                    </div>
                    <Button type="submit" disabled={busy} className="w-full">
                      {busy ? 'Closing...' : 'Close cash drawer'}
                    </Button>
                  </form>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Non-cash summary (separate)</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {summary.nonCashBreakdown.length === 0 ? (
                  <div className="p-4 text-[12.5px] text-[var(--dx-text-secondary)]">
                    No non-cash transactions on this date.
                  </div>
                ) : (
                  <table className="w-full text-left text-[12.5px]">
                    <thead className="border-y border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11px] uppercase text-[var(--dx-text-secondary)]">
                      <tr>
                        <th className="px-4 py-2">Method</th>
                        <th className="px-4 py-2 text-right">Inflow</th>
                        <th className="px-4 py-2 text-right">Outflow</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--dx-border)] tabular-nums">
                      {summary.nonCashBreakdown.map((nc) => (
                        <tr key={nc.method}>
                          <td className="px-4 py-2 font-medium text-[var(--dx-navy)]">{nc.method.replace('_', ' ')}</td>
                          <td className="px-4 py-2 text-right text-[var(--dx-brand)]">{fmt(nc.inflowPaisa)}</td>
                          <td className="px-4 py-2 text-right text-[var(--dx-text-secondary)]">{fmt(nc.outflowPaisa)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Closing history</CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          {history.length === 0 ? (
            <div className="py-8 text-center text-[13px] text-[var(--dx-text-secondary)]">
              No closed daybook sessions yet.
            </div>
          ) : (
            <table className="w-full min-w-[700px] text-left text-[13px]">
              <thead className="border-y border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--dx-text-secondary)]">
                <tr>
                  <th className="px-4 py-2.5">Date (BS/AD)</th>
                  <th className="px-4 py-2.5">Register</th>
                  <th className="px-4 py-2.5 text-right">Opening</th>
                  <th className="px-4 py-2.5 text-right">Expected</th>
                  <th className="px-4 py-2.5 text-right">Actual</th>
                  <th className="px-4 py-2.5 text-right">Variance</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dx-border)] tabular-nums">
                {history.map((h) => (
                  <tr key={h.id}>
                    <td className="px-4 py-2.5">
                      <span className="font-medium text-[var(--dx-navy)]">{h.businessDateBs}</span>{' '}
                      <span className="text-[11.5px] text-[var(--dx-text-secondary)]">{h.businessDateAd}</span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[12px]">{h.registerCode}</td>
                    <td className="px-4 py-2.5 text-right">{fmt(h.openingCashPaisa)}</td>
                    <td className="px-4 py-2.5 text-right">{fmt(h.expectedClosingPaisa)}</td>
                    <td className="px-4 py-2.5 text-right font-semibold">{h.actualClosingPaisa ? fmt(h.actualClosingPaisa) : '—'}</td>
                    <td className="px-4 py-2.5 text-right">{h.variancePaisa ? fmt(h.variancePaisa) : '—'}</td>
                    <td className="px-4 py-2.5">
                      <Badge tone={h.status === 'APPROVED' ? 'success' : 'info'}>{h.status}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Row({ label, value, positive, negative }: { label: string; value: string; positive?: boolean; negative?: boolean }) {
  return (
    <div className="flex items-center justify-between py-2 tabular-nums">
      <span className="text-[var(--dx-text-secondary)]">{label}</span>
      <span
        className={
          positive
            ? 'font-medium text-[var(--dx-brand)]'
            : negative
              ? 'font-medium text-[var(--dx-danger)]'
              : 'font-medium text-[var(--dx-navy)]'
        }
      >
        {value}
      </span>
    </div>
  );
}
