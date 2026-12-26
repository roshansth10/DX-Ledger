import React from 'react';
import { redirect } from 'next/navigation';
import { desc, eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import { tenantMemberships, users } from '@/db/schema';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { UsersClient } from '@/components/settings/users-client';

export default async function UsersSettingsPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!hasPermission(ctx.role, 'users:manage')) redirect('/');

  const members = await withTenantTx(
    { tenantId: ctx.tenantId, userId: ctx.userId },
    async (tx) =>
      tx
        .select({
          membershipId: tenantMemberships.id,
          userId: users.id,
          fullName: users.fullName,
          email: users.email,
          role: tenantMemberships.role,
          isActive: tenantMemberships.isActive,
          lastLoginAt: users.lastLoginAt,
        })
        .from(tenantMemberships)
        .innerJoin(users, eq(users.id, tenantMemberships.userId))
        .where(eq(tenantMemberships.tenantId, ctx.tenantId!))
        .orderBy(desc(tenantMemberships.createdAt)),
  );

  return (
    <UsersClient
      currentUserId={ctx.userId}
      initialMembers={members.map((m) => ({
        ...m,
        lastLoginAt: m.lastLoginAt ? m.lastLoginAt.toISOString() : null,
      }))}
    />
  );
}
