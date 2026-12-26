import React from 'react';
import { redirect } from 'next/navigation';
import { and, eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import { fiscalYears } from '@/db/schema';
import { getAuthContext } from '@/lib/auth/session';
import { AppShell } from '@/components/layout/app-shell';

export default async function AuthenticatedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = await getAuthContext();
  if (!ctx) redirect('/login');
  if (ctx.mfaPending) redirect('/login?mfa=1');
  if (!ctx.tenantId || !ctx.role || !ctx.tenantName) {
    if (ctx.isPlatformAdmin) redirect('/platform-admin');
    redirect('/login');
  }

  const fyCode = await withTenantTx({ tenantId: ctx.tenantId, userId: ctx.userId }, async (tx) => {
    const rows = await tx
      .select({ code: fiscalYears.code })
      .from(fiscalYears)
      .where(and(eq(fiscalYears.tenantId, ctx.tenantId!), eq(fiscalYears.isActive, true)))
      .limit(1);
    return rows[0]?.code ?? '2083/84';
  });

  return (
    <AppShell
      user={{
        fullName: ctx.fullName,
        email: ctx.email,
        isPlatformAdmin: ctx.isPlatformAdmin,
        isShowcaseUser: ctx.isShowcaseUser,
        mfaEnabled: ctx.mfaEnabled,
      }}
      activeTenant={{
        tenantId: ctx.tenantId,
        displayName: ctx.tenantName,
        role: ctx.role,
        complianceMode: ctx.complianceMode,
        fiscalYearCode: fyCode,
      }}
      enabledModules={Array.from(ctx.enabledModules)}
      workspaces={ctx.workspaces.map((w) => ({
        tenantId: w.tenantId,
        slug: w.slug,
        displayName: w.displayName,
        role: w.role,
        complianceMode: w.complianceMode,
      }))}
    >
      {children}
    </AppShell>
  );
}
