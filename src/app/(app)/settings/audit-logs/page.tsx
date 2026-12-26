import React from 'react';
import { redirect } from 'next/navigation';
import { desc, eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import { auditLogs, users } from '@/db/schema';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

export default async function AuditLogsPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!hasPermission(ctx.role, 'audit:view')) redirect('/');

  const logs = await withTenantTx(
    { tenantId: ctx.tenantId, userId: ctx.userId },
    async (tx) =>
      tx
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          entityType: auditLogs.entityType,
          entityId: auditLogs.entityId,
          metadata: auditLogs.metadata,
          actorName: users.fullName,
          ipAddress: auditLogs.ipAddress,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs)
        .leftJoin(users, eq(users.id, auditLogs.actorUserId))
        .orderBy(desc(auditLogs.createdAt))
        .limit(100),
  );

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
          Audit Logs
        </h1>
        <p className="mt-0.5 text-[13px] text-[var(--dx-text-secondary)]">
          Append-only, secret-redacted trail of critical workspace actions.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent Events</CardTitle>
          <Badge tone="neutral">Append-only</Badge>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[11.5px] font-semibold uppercase tracking-wide text-[var(--dx-text-secondary)]">
              <tr>
                <th className="px-4 py-2.5">Timestamp (UTC)</th>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Actor</th>
                <th className="px-4 py-2.5">Entity</th>
                <th className="px-4 py-2.5">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--dx-border)]">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[var(--dx-text-secondary)]">
                    No audit entries recorded yet.
                  </td>
                </tr>
              ) : (
                logs.map((l) => (
                  <tr key={l.id.toString()}>
                    <td className="px-4 py-2.5 text-[12px] text-[var(--dx-text-secondary)] tabular-nums whitespace-nowrap">
                      {new Date(l.createdAt).toISOString().slice(0, 19).replace('T', ' ')}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[12px] font-medium text-[var(--dx-navy)]">
                      {l.action}
                    </td>
                    <td className="px-4 py-2.5 text-[var(--dx-text-secondary)]">
                      {l.actorName ?? 'System'}
                    </td>
                    <td className="px-4 py-2.5 text-[12px] font-mono text-[var(--dx-text-secondary)]">
                      {l.entityType}:{l.entityId.slice(0, 8)}
                    </td>
                    <td className="px-4 py-2.5 text-[12px] text-[var(--dx-text-secondary)]">
                      {l.ipAddress ?? '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
