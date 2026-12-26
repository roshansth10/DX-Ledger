import React from 'react';
import { redirect } from 'next/navigation';
import { eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import { tenantModules, tenants } from '@/db/schema';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { BusinessSettingsClient } from '@/components/settings/business-settings-client';

export default async function BusinessSettingsPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!hasPermission(ctx.role, 'settings:manage')) redirect('/');

  const { tenant, modules } = await withTenantTx(
    { tenantId: ctx.tenantId, userId: ctx.userId },
    async (tx) => {
      const [t] = await tx.select().from(tenants).where(eq(tenants.id, ctx.tenantId!)).limit(1);
      const mods = await tx
        .select({ moduleKey: tenantModules.moduleKey, isEnabled: tenantModules.isEnabled })
        .from(tenantModules)
        .where(eq(tenantModules.tenantId, ctx.tenantId!));
      return { tenant: t, modules: mods };
    },
  );

  if (!tenant) redirect('/');

  return (
    <BusinessSettingsClient
      initialTenant={{
        displayName: tenant.displayName,
        legalName: tenant.legalName,
        panNumber: tenant.panNumber,
        vatRegistered: tenant.vatRegistered,
        address: tenant.address,
        phone: tenant.phone,
        email: tenant.email,
        website: tenant.website,
        numberFormat: tenant.numberFormat,
        complianceMode: tenant.complianceMode,
        advanceTaxPolicy: tenant.advanceTaxPolicy,
      }}
      modules={modules}
    />
  );
}
