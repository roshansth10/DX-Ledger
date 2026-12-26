import { NextResponse } from 'next/server';
import {
  extractClientIp,
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
} from '@/lib/auth/guards';
import { getAdjustmentDetailForPdf } from '@/modules/billing/adjustments';
import { recordPrintRequest } from '@/modules/billing/invoices';
import { generateDocumentPdf } from '@/modules/billing/pdf';

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'reports:view');
  if (permErr) return permErr;

  const { id } = await context.params;
  const url = new URL(req.url);
  const format = url.searchParams.get('format') === 'thermal80' ? 'THERMAL_80MM' : 'A4';
  const detail = await getAdjustmentDetailForPdf(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    'CREDIT',
    id,
  );
  if (!detail) return NextResponse.json({ error: 'Credit note not found' }, { status: 404 });

  const printMeta = await recordPrintRequest(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    { documentType: 'CREDIT_NOTE', documentId: id, format, ipAddress: extractClientIp(req) },
  );

  const buf = await generateDocumentPdf(
    {
      documentType: 'CREDIT_NOTE',
      title: 'CREDIT NOTE (DEMO)',
      documentNumber: detail.note.noteNumber ?? 'CN',
      complianceMode: detail.note.complianceMode,
      copyLabel: printMeta.copyLabel,
      numberFormat: auth.ctx.numberFormat,
      dateAd: detail.note.noteDateAd,
      reason: `${detail.note.reason} (Ref: ${detail.originalInvoiceNumber})`,
      seller: {
        name: detail.tenant?.legalName ?? auth.ctx.tenantName ?? 'Business',
        address: detail.tenant?.address,
        phone: detail.tenant?.phone,
        pan: detail.tenant?.panNumber,
      },
      buyer: {
        name: detail.cust?.name ?? 'Customer',
        address: detail.cust?.address,
        pan: detail.cust?.panVatNumber,
      },
      items: detail.items.map((it) => ({
        title: it.title,
        unit: it.unit,
        quantityMilli: it.quantityMilli,
        ratePaisa: it.ratePaisa,
        discountPaisa: 0n,
        taxClass: it.taxClass,
        lineTotalPaisa: it.lineTotalPaisa,
      })),
      totals: {
        subtotalPaisa: detail.note.subtotalPaisa,
        discountPaisa: 0n,
        taxablePaisa: detail.note.taxablePaisa,
        exemptPaisa: detail.note.exemptPaisa,
        vatPaisa: detail.note.vatPaisa,
        grandTotalPaisa: detail.note.grandTotalPaisa,
        amountInWords: detail.note.amountInWords,
      },
      printTimestampIso: new Date().toISOString(),
    },
    format,
  );
  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${detail.note.noteNumber ?? 'credit-note'}.pdf"`,
      'Cache-Control': 'no-store',
    },
  });
}
