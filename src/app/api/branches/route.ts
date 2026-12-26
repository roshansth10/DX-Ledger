import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import { tenantBranches } from '@/db/schema';
import { requireApiAuth, requireTenantContext } from '@/lib/auth/guards';

export async function GET() {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;

  const branches = await withTenantTx({ tenantId: t.tenantId, userId: auth.ctx.userId }, async (tx) =>
    tx
      .select({
        id: tenantBranches.id,
        code: tenantBranches.code,
        name: tenantBranches.name,
        isDefault: tenantBranches.isDefault,
      })
      .from(tenantBranches)
      .where(eq(tenantBranches.tenantId, t.tenantId)),
  );
  return NextResponse.json({ branches });
}
