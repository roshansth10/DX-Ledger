import { redirect } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { getCbmsSettingsAndQueue } from '@/modules/billing/cbms';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

export const dynamic = 'force-dynamic';

export default async function CbmsSettingsPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId || !ctx.role) redirect('/login');
  if (!hasPermission(ctx.role, 'settings:manage')) {
    return (
      <div className="rounded-[8px] border border-[var(--dx-danger-border)] bg-[var(--dx-danger-soft)] p-6 text-[13.5px] text-[var(--dx-danger)]">
        Only business owners can access IRD CBMS monitoring and configuration.
      </div>
    );
  }

  const data = await getCbmsSettingsAndQueue({ tenantId: ctx.tenantId, userId: ctx.userId });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--dx-navy)]">
          IRD CBMS Integration &amp; Sync Queue
        </h1>
        <p className="mt-0.5 text-[13px] text-[var(--dx-text-secondary)]">
          Central Billing Monitoring System outbox, redacted logs, and regulatory activation status.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Regulatory Activation Gate</CardTitle>
          <Badge tone={data.envApproved ? 'success' : 'warning'}>
            {data.envApproved ? 'ENV APPROVED' : 'LOCKED — PENDING APPROVAL'}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-2 text-[13px] text-[var(--dx-text-secondary)]">
          <p>
            Live transmission to <code>cbapi.ird.gov.np</code> remains disabled until official IRD software listing verification is completed and <code>COMPLIANCE_IRD_LISTING_APPROVED=true</code> is activated.
          </p>
          <p>
            Credentials are encrypted server-side with AES-256-GCM and redacted from all logs and UI views.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Outbox Queue ({data.outbox.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {data.outbox.length === 0 ? (
            <p className="text-[13px] text-[var(--dx-text-secondary)]">No CBMS outbox entries queued yet.</p>
          ) : (
            <div className="divide-y divide-[var(--dx-border)] text-[12.5px]">
              {data.outbox.map((row) => (
                <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                  <div>
                    <div className="font-medium text-[var(--dx-navy)]">{row.documentType}</div>
                    <div className="font-mono text-[11px] text-[var(--dx-text-muted)]">{row.documentId}</div>
                  </div>
                  <span>Attempts: {row.attemptCount}</span>
                  <span>{row.lastIrdCode ? `IRD ${row.lastIrdCode}` : row.lastError ?? '—'}</span>
                  <Badge tone={row.status === 'SYNCED' ? 'success' : row.status === 'FAILED' || row.status === 'UNCERTAIN' ? 'danger' : 'neutral'}>
                    {row.status}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
