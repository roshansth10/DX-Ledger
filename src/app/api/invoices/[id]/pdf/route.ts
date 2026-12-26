import { NextResponse } from 'next/server';
import {
  extractClientIp,
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
} from '@/lib/auth/guards';
import { getInvoiceDetail, recordPrintRequest } from '@/modules/billing/invoices';
import { generateDocumentPdf } from '@/modules/billing/pdf';

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'invoices:read');
  if (permErr) return permErr;

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid invoice ID' }, { status: 400 });
  }

  const url = new URL(req.url);
  const format = url.searchParams.get('format') === 'thermal80' ? 'THERMAL_80MM' : 'A4';

  const detail = await getInvoiceDetail({ tenantId: t.tenantId, userId: auth.ctx.userId }, id);
  if (!detail) return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });

  const printMeta = await recordPrintRequest(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    {
      documentType: 'INVOICE',
      documentId: id,
      format,
      isDraft: detail.invoice.status === 'DRAFT',
      ipAddress: extractClientIp(req),
    },
  );

  const seller = (detail.invoice.sellerSnapshot ?? {}) as Record<string, string | null>;
  const buyer = (detail.invoice.buyerSnapshot ?? {}) as Record<string, string | null>;
  const titleMap = {
    TAX_INVOICE: detail.invoice.complianceMode === 'DEMO' ? 'DEMO INVOICE' : 'TAX INVOICE',
    PAN_BILL: detail.invoice.complianceMode === 'DEMO' ? 'DEMO PAN BILL' : 'INVOICE (PAN)',
    ABBREVIATED: detail.invoice.complianceMode === 'DEMO' ? 'DEMO ABBREVIATED BILL' : 'ABBREVIATED TAX INVOICE',
  };

  const pdfBuffer = await generateDocumentPdf(
    {
      documentType: 'INVOICE',
      title: titleMap[detail.invoice.invoiceType],
      documentNumber: detail.invoice.invoiceNumber ?? `DRAFT-${id.slice(0, 8)}`,
      complianceMode: detail.invoice.complianceMode,
      copyLabel: printMeta.copyLabel,
      numberFormat: auth.ctx.numberFormat,
      dateAd: detail.invoice.invoiceDateAd,
      dueDateAd: detail.invoice.dueDateAd,
      referenceLabel: detail.invoice.referenceCode,
      seller: {
        name: seller.name ?? auth.ctx.tenantName ?? 'Business',
        address: seller.address,
        phone: seller.phone,
        email: seller.email,
        pan: seller.pan,
      },
      buyer: {
        name: buyer.name ?? 'Customer',
        address: buyer.address,
        phone: buyer.phone,
        pan: buyer.pan,
      },
      items: detail.items.map((it) => ({
        title: it.title,
        description: it.description,
        unit: it.unit,
        quantityMilli: BigInt(it.quantityMilli),
        ratePaisa: BigInt(it.ratePaisa),
        discountPaisa: BigInt(it.lineDiscountPaisa) + BigInt(it.allocatedInvoiceDiscountPaisa),
        taxClass: it.taxClass,
        lineTotalPaisa: BigInt(it.lineTotalPaisa),
      })),
      totals: {
        subtotalPaisa: BigInt(detail.invoice.subtotalPaisa),
        discountPaisa: BigInt(detail.invoice.discountPaisa),
        taxablePaisa: BigInt(detail.invoice.taxablePaisa),
        exemptPaisa: BigInt(detail.invoice.exemptPaisa),
        vatPaisa: BigInt(detail.invoice.vatPaisa),
        grandTotalPaisa: BigInt(detail.invoice.grandTotalPaisa),
        allocatedPaisa: BigInt(detail.invoice.paidPaisa),
        balanceDuePaisa: BigInt(detail.invoice.balanceDuePaisa),
        amountInWords: detail.invoice.amountInWords,
      },
      notes: detail.invoice.notes,
      terms: detail.invoice.paymentTerms,
      printTimestampIso: new Date().toISOString(),
    },
    format,
  );

  const safeNum = (detail.invoice.invoiceNumber ?? 'draft').replace(/[^a-zA-Z0-9_-]/g, '_');
  const suffix = format === 'THERMAL_80MM' ? '80mm' : 'a4';
  return new NextResponse(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${safeNum}-${suffix}.pdf"`,
      'X-DX-Copy-Label': printMeta.copyLabel,
      'Cache-Control': 'no-store',
    },
  });
}
