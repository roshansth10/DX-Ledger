import type { MetadataRoute } from 'next';
import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { tenants, venueWebsites } from '@/db/schema';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
  try {
    const db = getDb();
    const rows = await db
      .select({
        slug: tenants.slug,
        complianceMode: tenants.complianceMode,
        status: venueWebsites.status,
        noindex: venueWebsites.noindex,
        updatedAt: venueWebsites.updatedAt,
      })
      .from(venueWebsites)
      .innerJoin(tenants, eq(tenants.id, venueWebsites.tenantId));

    // Only published, non-noindex, non-DEMO venues appear in the public sitemap
    const publicSites = rows.filter(
      (r) => r.status === 'PUBLISHED' && !r.noindex && r.complianceMode !== 'DEMO',
    );

    const out: MetadataRoute.Sitemap = [];
    for (const s of publicSites) {
      for (const p of ['', '/about', '/halls', '/packages', '/gallery', '/availability', '/estimator', '/inquire', '/contact']) {
        out.push({
          url: `${baseUrl}/v/${s.slug}${p}`,
          lastModified: s.updatedAt,
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}
