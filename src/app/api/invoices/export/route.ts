import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { buildCsv } from '@/lib/csv';
import { paisaToPlainString } from '@/lib/money';
import { requireApiAuth, requireApiPermission, requireTenantContext } from '@/lib/auth/guards';
import { listInvoices } from '@/modules/billing/invoices';

export async function GET(req: Request) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'invoices:read');
  if (permErr) return permErr;

  const url = new URL(req.url);
  const format = url.searchParams.get('format') === 'xlsx' ? 'xlsx' : 'csv';
  const { rows } = await listInvoices(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    {
      search: url.searchParams.get('search') ?? undefined,
      dateFrom: url.searchParams.get('dateFrom') ?? undefined,
      dateTo: url.searchParams.get('dateTo') ?? undefined,
      status: url.searchParams.get('status') ?? undefined,
      paymentStatus: url.searchParams.get('paymentStatus') ?? undefined,
      page: 1,
      pageSize: 100,
    },
  );

  const headers = [
    'Invoice #',
    'Customer',
    'Date (BS)',
    'Date (AD)',
    'Due Date',
    'Document Status',
    'Payment Status',
    'Total (NPR)',
    'Paid (NPR)',
    'Balance Due (NPR)',
  ];
  const data = rows.map((r) => [
    r.invoiceNumber ?? 'DRAFT',
    r.customerName,
    r.invoiceDateBs,
    r.invoiceDateAd,
    r.dueDateAd ?? '',
    r.documentStatus,
    r.paymentStatus ?? '',
    paisaToPlainString(BigInt(r.grandTotalPaisa)),
    paisaToPlainString(BigInt(r.paidPaisa)),
    paisaToPlainString(BigInt(r.balanceDuePaisa)),
  ]);

  if (format === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Invoices (DEMO)');
    ws.addRow(['DX Ledger — Preliminary DEMO Export (Not valid for tax filing)']);
    ws.addRow(headers);
    for (const row of data) ws.addRow(row);
    ws.getRow(2).font = { bold: true };
    const buf = await wb.xlsx.writeBuffer();
    return new NextResponse(new Uint8Array(buf as ArrayBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="invoices-demo.xlsx"',
      },
    });
  }

  const csv = buildCsv(headers, data);
  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="invoices-demo.csv"',
    },
  });
}
