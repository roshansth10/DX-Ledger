import { NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { withPlatformAdminTx } from '@/db';
import { supportAccessGrants, tenants } from '@/db/schema';
import { requireApiPlatformAdmin, verifyCsrfOrigin } from '@/lib/auth/guards';

export async function GET() {
  const auth = await requireApiPlatformAdmin();
  if (auth.error) return auth.error;

  const grants = await withPlatformAdminTx(auth.ctx.userId, async (tx) => {
    return tx
      .select({
        id: supportAccessGrants.id,
        tenantId: supportAccessGrants.tenantId,
        tenantName: tenants.displayName,
        scope: supportAccessGrants.scope,
        reason: supportAccessGrants.reason,
        expiresAt: supportAccessGrants.expiresAt,
        revokedAt: supportAccessGrants.revokedAt,
        createdAt: supportAccessGrants.createdAt,
      })
      .from(supportAccessGrants)
      .leftJoin(tenants, eq(tenants.id, supportAccessGrants.tenantId))
      .orderBy(desc(supportAccessGrants.createdAt))
      .limit(50);
  });

  return NextResponse.json({
    grants: grants.map((g) => ({
      ...g,
      expiresAt: g.expiresAt.toISOString(),
      revokedAt: g.revokedAt?.toISOString() ?? null,
      createdAt: g.createdAt.toISOString(),
    })),
  });
}

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiPlatformAdmin();
  if (auth.error) return auth.error;

  const id = new URL(req.url).searchParams.get('revokeId');
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: 'Valid revokeId required' }, { status: 400 });
  }

  await withPlatformAdminTx(auth.ctx.userId, async (tx) => {
    await tx
      .update(supportAccessGrants)
      .set({ revokedAt: new Date() })
      .where(eq(supportAccessGrants.id, id));
  });

  return NextResponse.json({ ok: true });
}
