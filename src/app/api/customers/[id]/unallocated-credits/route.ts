import { NextResponse } from 'next/server';
import { requireApiAuth, requireApiPermission, requireTenantContext } from '@/lib/auth/guards';
import { listUnallocatedCustomerCredits } from '@/modules/billing/payments';

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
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
  const credits = await listUnallocatedCustomerCredits(
    { tenantId: t.tenantId, userId: auth.ctx.userId },
    id,
  );
  return NextResponse.json({ credits });
}
