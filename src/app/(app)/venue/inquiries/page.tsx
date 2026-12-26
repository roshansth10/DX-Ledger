import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { asc, desc, eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import { tenantBranches } from '@/db/schema';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { listInquiries } from '@/modules/venue/inquiries';
import { listHalls } from '@/modules/venue/halls';
import { InquiriesClient } from '@/components/venue/inquiries-client';

export default async function VenueInquiriesPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId) redirect('/login');
  if (!ctx.enabledModules.has('venue_banquet')) notFound();
  if (!hasPermission(ctx.role, 'venue:manage')) redirect('/venue/calendar');

  const [inquiries, halls, branches] = await Promise.all([
    listInquiries({ tenantId: ctx.tenantId, userId: ctx.userId }),
    listHalls({ tenantId: ctx.tenantId, userId: ctx.userId }),
    withTenantTx({ tenantId: ctx.tenantId, userId: ctx.userId }, async (tx) =>
      tx.select({ id: tenantBranches.id, name: tenantBranches.name }).from(tenantBranches).where(eq(tenantBranches.tenantId, ctx.tenantId!)).orderBy(desc(tenantBranches.isDefault), asc(tenantBranches.name)),
    ),
  ]);

  return (
    <InquiriesClient
      initialInquiries={inquiries}
      halls={halls.map((h) => ({ id: h.id, name: h.name }))}
      branches={branches}
      numberFormat={ctx.numberFormat}
    />
  );
}
