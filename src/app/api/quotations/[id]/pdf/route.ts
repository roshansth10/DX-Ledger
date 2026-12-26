import { NextResponse } from 'next/server';
import { paisaToNepaliWords } from '@/lib/amount-in-words';
import { requireApiAuth, requireApiPermission, requireTenantContext } from '@/lib/auth/guards';
import { getQuotationDetail } from '@/modules/billing/quotations';
import { generateDocumentPdf } from '@/modules/billing/pdf';

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'quotations:manage');
  if (permErr) return permErr;

  const { id } = await context.params;
  const detail = await getQuotationDetail({ tenantId: t.tenantId, userId: auth.ctx.userId }, id);
  if (!detail) return NextResponse.json({ error: 'Quotation not found' }, { status: 404 });

  const buf = await generateDocumentPdf(
    {
      documentType: 'QUOTATION',
      title: 'QUOTATION / ESTIMATE',
      documentNumber: detail.q.quoteNumber,
      complianceMode: 'DEMO',
      copyLabel: 'ESTIMATE — NOT A TAX INVOICE',
      numberFormat: auth.ctx.numberFormat,
      dateAd: detail.q.quoteDateAd,
      dueDateAd: detail.q.validUntilAd,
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
      items: detail.items.map((it) => ({
        title: it.title,
        description: it.description,
        unit: it.unit,
        quantityMilli: it.quantityMilli,
        ratePaisa: it.ratePaisa,
        discountPaisa: it.lineDiscountPaisa,
        taxClass: it.taxClass,
        lineTotalPaisa: it.lineTotalPaisa,
      })),
      totals: {
        subtotalPaisa: detail.q.subtotalPaisa,
        discountPaisa: detail.q.discountPaisa,
        taxablePaisa: detail.q.taxablePaisa,
        exemptPaisa: detail.q.exemptPaisa,
        vatPaisa: detail.q.vatPaisa,
        grandTotalPaisa: detail.q.grandTotalPaisa,
        amountInWords: paisaToNepaliWords(detail.q.grandTotalPaisa),
      },
      terms: detail.q.terms,
      notes: detail.q.notes,
      printTimestampIso: new Date().toISOString(),
    },
    'A4',
  );

  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${detail.q.quoteNumber}.pdf"`,
      'Cache-Control': 'no-store',
    },
  });
}
