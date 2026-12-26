import { NextResponse } from 'next/server';
import { paisaToNepaliWords } from '@/lib/amount-in-words';
import {
  extractClientIp,
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
} from '@/lib/auth/guards';
import { getPaymentDetailForPdf } from '@/modules/billing/payments';
import { recordPrintRequest } from '@/modules/billing/invoices';
import { generateDocumentPdf } from '@/modules/billing/pdf';

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'invoices:read');
  if (permErr) return permErr;

  const { id } = await context.params;
  const url = new URL(req.url);
  const format = url.searchParams.get('format') === 'thermal80' ? 'THERMAL_80MM' : 'A4';

  const detail = await getPaymentDetailForPdf({ tenantId: t.tenantId, userId: auth.ctx.userId }, id);
  if (!detail?.pay) return NextResponse.json({ error: 'Payment not found' }, { status: 404 });

  const printMeta = await recordPrintRequest(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    { documentType: 'RECEIPT', documentId: id, format, ipAddress: extractClientIp(req) },
  );

  const label = detail.pay.ledgerType.replaceAll('_', ' ');
  const buf = await generateDocumentPdf(
    {
      documentType: 'RECEIPT',
      title: `PAYMENT RECEIPT (${label})`,
      documentNumber: detail.pay.receiptNumber,
      complianceMode: 'DEMO',
      copyLabel: printMeta.copyLabel,
      numberFormat: auth.ctx.numberFormat,
      dateAd: detail.pay.paymentDateAd,
      referenceLabel: detail.pay.referenceNo ?? detail.pay.method,
      seller: {
        name: detail.tenant?.legalName ?? auth.ctx.tenantName ?? 'Business',
        address: detail.tenant?.address,
        phone: detail.tenant?.phone,
        pan: detail.tenant?.panNumber,
      },
      buyer: {
        name: detail.customer?.name ?? 'Customer',
        address: detail.customer?.address,
        phone: detail.customer?.phone,
        pan: detail.customer?.panVatNumber,
      },
      items: [
        {
          title: `${label} — ${detail.pay.method.replaceAll('_', ' ')}`,
          description: detail.pay.chequeNo
            ? `Cheque #${detail.pay.chequeNo} (${detail.pay.bankName ?? ''})`
            : detail.pay.notes,
          unit: 'Receipt',
          quantityMilli: 1000n,
          ratePaisa: detail.pay.amountPaisa,
          discountPaisa: 0n,
          taxClass: 'NON_VAT',
          lineTotalPaisa: detail.pay.amountPaisa,
        },
      ],
      totals: {
        subtotalPaisa: detail.pay.amountPaisa,
        discountPaisa: 0n,
        taxablePaisa: detail.pay.taxBasePaisa,
        exemptPaisa: 0n,
        vatPaisa: detail.pay.taxVatPaisa,
        grandTotalPaisa: detail.pay.amountPaisa,
        amountInWords: paisaToNepaliWords(detail.pay.amountPaisa),
      },
      notes: 'Transaction recorded in DX Ledger. Payment method labels do not imply live gateway integration.',
      printTimestampIso: new Date().toISOString(),
    },
    format,
  );

  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${detail.pay.receiptNumber}.pdf"`,
      'X-DX-Copy-Label': printMeta.copyLabel,
      'Cache-Control': 'no-store',
    },
  });
}
