'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Download, FilePlus2, Archive, Check, AlertCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatNpr, type NumberGrouping } from '@/lib/money';
import type { CustomerDetailDto } from '@/modules/billing/customers';

export function CustomerDetailClient({
  initialDetail,
  numberFormat,
  canManage,
}: {
  initialDetail: CustomerDetailDto;
  numberFormat: NumberGrouping;
  canManage: boolean;
}) {
  const router = useRouter();
  const [detail, setDetail] = React.useState(initialDetail);
  const [tab, setTab] = React.useState<'statement' | 'invoices' | 'payments' | 'profile'>('statement');
  const [profile, setProfile] = React.useState({
    name: detail.name,
    panVatNumber: detail.panVatNumber ?? '',
    phone: detail.phone ?? '',
    email: detail.email ?? '',
    address: detail.address ?? '',
    notes: detail.notes ?? '',
  });
  const [msg, setMsg] = React.useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = React.useState(false);

  const fmt = (p: string) => formatNpr(BigInt(p), { grouping: numberFormat });

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/customers/${detail.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profile),
      });
      if (!res.ok) {
        const j = (await res.json()) as { error?: string };
        setMsg({ type: 'err', text: j.error ?? 'Failed to update profile' });
        return;
      }
      setDetail((d) => ({ ...d, ...profile }));
      setMsg({
        type: 'ok',
        text: 'Customer profile updated. Historical issued invoice snapshots remain unchanged.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function archiveCustomer() {
    setBusy(true);
    try {
      const res = await fetch(`/api/customers/${detail.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !detail.isActive }),
      });
      if (res.ok) {
        setDetail((d) => ({ ...d, isActive: !d.isActive }));
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1280px] space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            href="/customers"
            className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--dx-text-secondary)] hover:text-[var(--dx-navy)] mb-1"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Customers
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
              {detail.name}
            </h1>
            <Badge tone="neutral">{detail.customerType}</Badge>
            {!detail.isActive && <Badge tone="warning">Archived</Badge>}
          </div>
          <p className="mt-0.5 text-[12.5px] text-[var(--dx-text-secondary)]">
            {[detail.panVatNumber ? `PAN/VAT: ${detail.panVatNumber}` : null, detail.phone, detail.address]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <a href={`/api/customers/${detail.id}/statement?format=csv`}>
              <Download className="h-3.5 w-3.5" /> Statement CSV
            </a>
          </Button>
          {canManage && (
            <Button variant="outline" size="sm" onClick={archiveCustomer} disabled={busy}>
              <Archive className="h-3.5 w-3.5" /> {detail.isActive ? 'Archive' : 'Restore'}
            </Button>
          )}
          <Button asChild size="sm">
            <Link href={`/invoices/new?customerId=${detail.id}`}>
              <FilePlus2 className="h-3.5 w-3.5" /> New invoice
            </Link>
          </Button>
        </div>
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

      {/* Summary KPI strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiBox label="Total Invoiced" value={fmt(detail.totalInvoicedPaisa)} />
        <KpiBox label="Allocated Payments" value={fmt(detail.totalAllocatedPaisa)} tone="green" />
        <KpiBox label="Unallocated Advances" value={fmt(detail.unallocatedAdvancesPaisa)} />
        <KpiBox label="Outstanding Receivable" value={fmt(detail.outstandingBalancePaisa)} bold />
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-[var(--dx-border)] overflow-x-auto">
        {(['statement', 'invoices', 'payments', 'profile'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-3.5 py-2 text-[13px] font-medium border-b-2 transition-colors capitalize cursor-pointer whitespace-nowrap ${
              tab === t
                ? 'border-[var(--dx-brand)] text-[var(--dx-brand)]'
                : 'border-transparent text-[var(--dx-text-secondary)] hover:text-[var(--dx-navy)]'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === 'statement' && (
        <Card>
          <CardHeader>
            <CardTitle>Customer Statement</CardTitle>
            <span className="text-[11.5px] text-[var(--dx-text-secondary)]">
              Security deposits held separately: NPR {fmt(detail.securityDepositsPaisa)}
            </span>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase text-[var(--dx-text-secondary)]">
                <tr>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Reference</th>
                  <th className="px-4 py-2.5">Description</th>
                  <th className="px-4 py-2.5 text-right">Debit</th>
                  <th className="px-4 py-2.5 text-right">Credit</th>
                  <th className="px-4 py-2.5 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dx-border)]">
                {detail.statement.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-[var(--dx-text-secondary)]">
                      No statement activity recorded yet.
                    </td>
                  </tr>
                ) : (
                  detail.statement.map((s, idx) => (
                    <tr key={`${s.reference}-${idx}`}>
                      <td className="px-4 py-2.5 tabular-nums whitespace-nowrap">
                        <div>{s.dateBs}</div>
                        <div className="text-[11px] text-[var(--dx-text-secondary)]">{s.dateAd}</div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[12px]">{s.reference}</td>
                      <td className="px-4 py-2.5">{s.description}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {BigInt(s.debitPaisa) > 0n ? fmt(s.debitPaisa) : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[var(--dx-brand)]">
                        {BigInt(s.creditPaisa) > 0n ? fmt(s.creditPaisa) : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-semibold">
                        {fmt(s.runningBalancePaisa)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'invoices' && (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase text-[var(--dx-text-secondary)]">
                <tr>
                  <th className="px-4 py-2.5">Invoice #</th>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Total</th>
                  <th className="px-4 py-2.5 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dx-border)]">
                {detail.invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="px-4 py-2.5 font-mono text-[12px]">
                      <Link href={`/invoices/${inv.id}`} className="text-[var(--dx-brand)] hover:underline">
                        {inv.invoiceNumber ?? 'DRAFT'}
                      </Link>
                    </td>
                    <td className="px-4 py-2.5 tabular-nums">{inv.invoiceDateAd}</td>
                    <td className="px-4 py-2.5"><Badge tone={inv.status === 'ISSUED' ? 'success' : 'neutral'}>{inv.status}</Badge></td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{fmt(inv.grandTotalPaisa)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-medium">{fmt(inv.balancePaisa)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'payments' && (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase text-[var(--dx-text-secondary)]">
                <tr>
                  <th className="px-4 py-2.5">Receipt</th>
                  <th className="px-4 py-2.5">Ledger Type</th>
                  <th className="px-4 py-2.5">Method</th>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5 text-right">Allocated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dx-border)]">
                {detail.payments.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-2.5 font-mono text-[12px]">{p.receiptNumber}</td>
                    <td className="px-4 py-2.5"><Badge tone="neutral">{p.ledgerType.replace('_', ' ')}</Badge></td>
                    <td className="px-4 py-2.5">{p.method.replace('_', ' ')}</td>
                    <td className="px-4 py-2.5 tabular-nums">{p.paymentDateAd}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-medium">{fmt(p.amountPaisa)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{fmt(p.allocatedPaisa)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'profile' && (
        <Card>
          <CardContent className="p-5">
            <form onSubmit={saveProfile} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="profName">Customer Name</Label>
                <Input id="profName" required value={profile.name} onChange={(e) => setProfile((p) => ({ ...p, name: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="profPan">PAN / VAT</Label>
                <Input id="profPan" value={profile.panVatNumber} onChange={(e) => setProfile((p) => ({ ...p, panVatNumber: e.target.value }))} className="font-mono" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="profPhone">Phone</Label>
                <Input id="profPhone" value={profile.phone} onChange={(e) => setProfile((p) => ({ ...p, phone: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="profEmail">Email</Label>
                <Input id="profEmail" type="email" value={profile.email} onChange={(e) => setProfile((p) => ({ ...p, email: e.target.value }))} />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="profAddr">Billing Address</Label>
                <Input id="profAddr" value={profile.address} onChange={(e) => setProfile((p) => ({ ...p, address: e.target.value }))} />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="profNotes">Notes</Label>
                <Input id="profNotes" value={profile.notes} onChange={(e) => setProfile((p) => ({ ...p, notes: e.target.value }))} />
              </div>
              {canManage && (
                <div className="sm:col-span-2 flex justify-end">
                  <Button type="submit" disabled={busy}>
                    {busy ? 'Saving...' : 'Save profile'}
                  </Button>
                </div>
              )}
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function KpiBox({ label, value, tone, bold }: { label: string; value: string; tone?: 'green'; bold?: boolean }) {
  return (
    <Card className={tone === 'green' ? 'border-[#bfe3d0] bg-[var(--dx-brand-soft)]/50' : ''}>
      <CardContent className="p-3.5">
        <div className="text-[11.5px] text-[var(--dx-text-secondary)]">{label}</div>
        <div className={`mt-1 text-[18px] tabular-nums ${bold ? 'font-bold' : 'font-semibold'} ${tone === 'green' ? 'text-[var(--dx-brand)]' : 'text-[var(--dx-navy)]'}`}>
          NPR {value}
        </div>
      </CardContent>
    </Card>
  );
}
