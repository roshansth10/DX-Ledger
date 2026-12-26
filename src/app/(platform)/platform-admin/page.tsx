import React from 'react';
import { redirect } from 'next/navigation';
import { asc, eq } from 'drizzle-orm';
import { withPlatformAdminTx } from '@/db';
import { tenantModules, tenants } from '@/db/schema';
import { getAuthContext } from '@/lib/auth/session';
import { PlatformAdminClient } from '@/components/platform/platform-admin-client';

export default async function PlatformAdminPage() {
  const ctx = await getAuthContext();
  if (!ctx || ctx.mfaPending) redirect('/login');
  if (!ctx.isPlatformAdmin) redirect('/');

  const list = await withPlatformAdminTx(ctx.userId, async (tx) => {
    const rows = await tx
      .select({
        id: tenants.id,
        slug: tenants.slug,
        displayName: tenants.displayName,
        legalName: tenants.legalName,
        complianceMode: tenants.complianceMode,
        subscriptionPlan: tenants.subscriptionPlan,
        status: tenants.status,
      })
      .from(tenants)
      .orderBy(asc(tenants.displayName));

    const results = [];
    for (const t of rows) {
      const mods = await tx
        .select({ moduleKey: tenantModules.moduleKey, isEnabled: tenantModules.isEnabled })
        .from(tenantModules)
        .where(eq(tenantModules.tenantId, t.id));
      results.push({ ...t, modules: mods });
    }
    return results;
  });

  return (
    <PlatformAdminClient
      initialTenants={list}
      adminEmail={ctx.email}
      mfaEnabled={ctx.mfaEnabled}
      mfaRequired={ctx.mfaRequired}
    />
  );
}
