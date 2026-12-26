import { NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import { auditLogs, users } from '@/db/schema';
import {
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
} from '@/lib/auth/guards';

export async function GET() {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  if (auth.ctx.isShowcaseUser) {
    return NextResponse.json({ error: 'Restricted for Client Showcase account' }, { status: 403 });
  }
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'audit:view');
  if (permErr) return permErr;

  const logs = await withTenantTx({ tenantId: t.tenantId, userId: auth.ctx.userId }, async (tx) => {
    return tx
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        metadata: auditLogs.metadata,
        actorName: users.fullName,
        actorEmail: users.email,
        ipAddress: auditLogs.ipAddress,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.actorUserId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(100);
  });

  return NextResponse.json({
    logs: logs.map((l) => ({ ...l, id: l.id.toString() })),
  });
}
