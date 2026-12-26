import { notFound, redirect } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { getWebsiteAdminData } from '@/modules/venue/website-admin';
import { WebsiteManagementClient } from '@/components/venue/website-management-client';

export const dynamic = 'force-dynamic';

export default async function VenueWebsiteAdminPage() {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.tenantId || !ctx.role) redirect('/login');
  if (!ctx.enabledModules.has('venue_banquet')) notFound();

  if (!hasPermission(ctx.role, 'venue:website_manage')) {
    return (
      <div className="rounded-[8px] border border-[var(--dx-danger-border)] bg-[var(--dx-danger-soft)] p-6 text-[13.5px] text-[var(--dx-danger)]">
        Only Owners and Managers can edit or publish the venue website.
      </div>
    );
  }

  const data = await getWebsiteAdminData({ tenantId: ctx.tenantId, userId: ctx.userId });

  return (
    <WebsiteManagementClient
      initial={{
        ...data,
        tenantSlug: ctx.tenantSlug ?? '',
        publicWebsiteModuleEnabled: ctx.enabledModules.has('public_venue_site'),
      }}
    />
  );
}
