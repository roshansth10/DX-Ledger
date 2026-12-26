import React from 'react';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft, FileText, ReceiptText, Lock, History } from 'lucide-react';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { formatNpr, milliToQtyString } from '@/lib/money';
import { formatDualDate } from '@/lib/nepali-date';
import { getInvoiceDetail } from '@/modules/billing/invoices';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export default async function InvoiceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!hasPermission(ctx.role, 'invoices:read')) redirect('/');

  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const detail = await getInvoiceDetail({ tenantId: ctx.tenantId, userId: ctx.userId }, id);
  if (!detail) notFound();

  const inv = detail.invoice;
  const fmt = (p: string) => formatNpr(BigInt(p), { grouping: ctx.numberFormat });
  const dual = formatDualDate(inv.invoiceDateAd);
  const buyer = (inv.buyerSnapshot ?? {}) as Record<string, string | null>;
  const seller = (inv.sellerSnapshot ?? {}) as Record<string, string | null>;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            href="/invoices"
            className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--dx-text-secondary)] hover:text-[var(--dx-navy)] mb-1"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Invoices
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[22px] font-semibold font-mono text-[var(--dx-navy)]">
              {inv.invoiceNumber ?? 'DRAFT INVOICE'}
            </h1>
            <Badge tone={inv.status === 'ISSUED' ? 'success' : 'neutral'}>{inv.status}</Badge>
            <Badge tone="info">{inv.complianceMode}</Badge>
          </div>
          <p className="mt-0.5 text-[12.5px] text-[var(--dx-text-secondary)] tabular-nums">
            {dual.bs} ({dual.ad}) {inv.dueDateAd ? `· Due ${inv.dueDateAd}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {inv.status === 'DRAFT' && hasPermission(ctx.role, 'invoices:create') && (
            <Button asChild variant="outline" size="sm">
              <Link href={`/invoices/${id}/edit`}>Edit draft</Link>
            </Button>
          )}
          <Button asChild variant="outline" size="sm">
            <a href={`/api/invoices/${id}/pdf?format=a4`} target="_blank" rel="noreferrer">
              <FileText className="h-3.5 w-3.5" /> Print A4 PDF
            </a>
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href={`/api/invoices/${id}/pdf?format=thermal80`} target="_blank" rel="noreferrer">
              <ReceiptText className="h-3.5 w-3.5" /> 80mm Receipt
            </a>
          </Button>
        </div>
      </div>

      {inv.complianceMode === 'DEMO' && (
        <div className="flex items-center gap-2 rounded-[6px] border border-[var(--dx-info-border)] bg-[var(--dx-info-soft)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--dx-info)]">
          <Lock className="h-4 w-4 shrink-0" />
          <span>
            DEMO — NOT A VALID TAX INVOICE. Issued invoices are immutable at the PostgreSQL layer; corrections require a Credit Note or Debit Note.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Seller Snapshot</CardTitle></CardHeader>
          <CardContent className="text-[13px] space-y-1">
            <div className="font-semibold text-[var(--dx-navy)]">{seller.name}</div>
            {seller.address && <div className="text-[var(--dx-text-secondary)]">{seller.address}</div>}
            {seller.pan && <div className="font-mono text-[12px]">PAN/VAT: {seller.pan}</div>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Buyer Snapshot (Frozen)</CardTitle></CardHeader>
          <CardContent className="text-[13px] space-y-1">
            <div className="font-semibold text-[var(--dx-navy)]">{buyer.name}</div>
            {buyer.address && <div className="text-[var(--dx-text-secondary)]">{buyer.address}</div>}
            {buyer.phone && <div className="tabular-nums text-[var(--dx-text-secondary)]">{buyer.phone}</div>}
            {buyer.pan && <div className="font-mono text-[12px]">PAN/VAT: {buyer.pan}</div>}
          </CardContent>
        </Card>
      </div>

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase text-[var(--dx-text-secondary)]">
              <tr>
                <th className="px-4 py-2.5">Item</th>
                <th className="px-4 py-2.5 text-right">Qty</th>
                <th className="px-4 py-2.5 text-right">Rate</th>
                <th className="px-4 py-2.5 text-right">Discount</th>
                <th className="px-4 py-2.5 text-right">VAT</th>
                <th className="px-4 py-2.5 text-right">Line Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--dx-border)]">
              {detail.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-[var(--dx-text-secondary)]">
                    Summary-level seeded record (Phase 1 fixture).
                  </td>
                </tr>
              ) : (
                detail.items.map((it) => (
                  <tr key={it.id}>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-[var(--dx-navy)]">{it.title}</div>
                      {it.description && <div className="text-[11.5px] text-[var(--dx-text-secondary)]">{it.description}</div>}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {milliToQtyString(BigInt(it.quantityMilli))} {it.unit}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{fmt(it.ratePaisa)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {fmt((BigInt(it.lineDiscountPaisa) + BigInt(it.allocatedInvoiceDiscountPaisa)).toString())}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{fmt(it.lineVatPaisa)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-medium">{fmt(it.lineTotalPaisa)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <CardContent className="grid grid-cols-1 gap-4 border-t border-[var(--dx-border)] p-4 md:grid-cols-2">
          <div className="space-y-1 text-[12.5px]">
            <div className="font-semibold text-[var(--dx-text-secondary)] uppercase text-[11px]">Amount in words</div>
            <div className="text-[var(--dx-navy)]">{inv.amountInWords}</div>
            {inv.notes && (
              <>
                <div className="pt-2 font-semibold text-[var(--dx-text-secondary)] uppercase text-[11px]">Notes</div>
                <div className="text-[var(--dx-text-secondary)]">{inv.notes}</div>
              </>
            )}
          </div>
          <div className="space-y-1.5 text-[13px] tabular-nums">
            <div className="flex justify-between"><span className="text-[var(--dx-text-secondary)]">Subtotal</span><span>{fmt(inv.subtotalPaisa)}</span></div>
            {BigInt(inv.discountPaisa) > 0n && <div className="flex justify-between"><span className="text-[var(--dx-text-secondary)]">Discount</span><span>-{fmt(inv.discountPaisa)}</span></div>}
            <div className="flex justify-between"><span className="text-[var(--dx-text-secondary)]">Taxable</span><span>{fmt(inv.taxablePaisa)}</span></div>
            <div className="flex justify-between"><span className="text-[var(--dx-text-secondary)]">VAT (13%)</span><span>{fmt(inv.vatPaisa)}</span></div>
            <div className="flex justify-between border-t border-[var(--dx-border)] pt-1.5 font-bold text-[var(--dx-navy)]"><span>Grand Total (NPR)</span><span>{fmt(inv.grandTotalPaisa)}</span></div>
            <div className="flex justify-between"><span className="text-[var(--dx-text-secondary)]">Allocated Payments</span><span>-{fmt(inv.paidPaisa)}</span></div>
            <div className="flex justify-between rounded-[6px] bg-[var(--dx-brand-soft)] px-2.5 py-2 font-bold text-[var(--dx-brand)]"><span>Balance Due (NPR)</span><span>{fmt(inv.balanceDuePaisa)}</span></div>
          </div>
        </CardContent>
      </Card>

      {/* Print Request Audit Log */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <History className="h-4 w-4 text-[var(--dx-text-secondary)]" />
            <span>Print &amp; Reprint Audit Log</span>
          </CardTitle>
          <span className="text-[11.5px] text-[var(--dx-text-secondary)]">
            System print requests (physical output not verified)
          </span>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12.5px]">
            <thead className="border-b border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11px] font-semibold uppercase text-[var(--dx-text-secondary)]">
              <tr>
                <th className="px-4 py-2">Copy #</th>
                <th className="px-4 py-2">Label</th>
                <th className="px-4 py-2">Format</th>
                <th className="px-4 py-2">Requested At (UTC)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--dx-border)]">
              {detail.printLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-[var(--dx-text-secondary)]">
                    No print requests recorded yet.
                  </td>
                </tr>
              ) : (
                detail.printLogs.map((pl) => (
                  <tr key={pl.id}>
                    <td className="px-4 py-2 tabular-nums">{pl.copyNumber}</td>
                    <td className="px-4 py-2 font-medium">{pl.copyLabel}</td>
                    <td className="px-4 py-2">{pl.format}</td>
                    <td className="px-4 py-2 tabular-nums text-[var(--dx-text-secondary)]">
                      {pl.requestedAt.slice(0, 19).replace('T', ' ')}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
