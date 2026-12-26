import { NextResponse } from 'next/server';
import { buildCsv } from '@/lib/csv';
import { paisaToPlainString } from '@/lib/money';
import { requireApiAuth, requireApiPermission, requireTenantContext } from '@/lib/auth/guards';
import { getCustomerDetail } from '@/modules/billing/customers';

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'invoices:read');
  if (permErr) return permErr;

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid customer ID' }, { status: 400 });
  }

  const detail = await getCustomerDetail({ tenantId: t.tenantId, userId: auth.ctx.userId }, id);
  if (!detail) return NextResponse.json({ error: 'Customer not found' }, { status: 404 });

  const url = new URL(req.url);
  if (url.searchParams.get('format') === 'csv') {
    const csv = buildCsv(
      ['Date (AD)', 'Date (BS)', 'Type', 'Reference', 'Description', 'Debit (NPR)', 'Credit (NPR)', 'Running Balance (NPR)'],
      detail.statement.map((s) => [
        s.dateAd,
        s.dateBs,
        s.type,
        s.reference,
        s.description,
        paisaToPlainString(BigInt(s.debitPaisa)),
        paisaToPlainString(BigInt(s.creditPaisa)),
        paisaToPlainString(BigInt(s.runningBalancePaisa)),
      ]),
    );
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="statement-${detail.code ?? id.slice(0, 8)}.csv"`,
      },
    });
  }

  return NextResponse.json({ customer: detail.name, statement: detail.statement });
}
