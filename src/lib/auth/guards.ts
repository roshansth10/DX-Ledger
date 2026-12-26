import { headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { getAuthContext, type AuthContext } from '@/lib/auth/session';
import type { ModuleKey, TenantRole } from '@/db/schema';

const SHOWCASE_BLOCKED_PREFIXES = [
  '/api/platform',
  '/api/settings/cbms',
  '/api/settings/users',
  '/api/settings/audit-logs',
  '/api/settings/backups',
];

export type Permission =
  | 'dashboard:view_financials'
  | 'dashboard:view_operations'
  | 'invoices:read'
  | 'invoices:create'
  | 'invoices:issue'
  | 'customers:manage'
  | 'catalog:manage'
  | 'quotations:manage'
  | 'adjustments:create'
  | 'adjustments:approve'
  | 'payments:record'
  | 'payments:reverse'
  | 'purchases:manage'
  | 'expenses:manage'
  | 'daybook:manage'
  | 'daybook:approve'
  | 'reports:view'
  | 'settings:manage'
  | 'users:manage'
  | 'audit:view'
  | 'venue:view_schedule'
  | 'venue:manage'
  | 'venue:view_profitability'
  | 'venue:website_manage';

const ROLE_PERMISSIONS: Readonly<Record<TenantRole, ReadonlySet<Permission>>> = {
  OWNER: new Set<Permission>([
    'dashboard:view_financials',
    'dashboard:view_operations',
    'invoices:read',
    'invoices:create',
    'invoices:issue',
    'customers:manage',
    'catalog:manage',
    'quotations:manage',
    'adjustments:create',
    'adjustments:approve',
    'payments:record',
    'payments:reverse',
    'purchases:manage',
    'expenses:manage',
    'daybook:manage',
    'daybook:approve',
    'reports:view',
    'settings:manage',
    'users:manage',
    'audit:view',
    'venue:view_schedule',
    'venue:manage',
    'venue:view_profitability',
    'venue:website_manage',
  ]),
  MANAGER: new Set<Permission>([
    'dashboard:view_financials',
    'dashboard:view_operations',
    'invoices:read',
    'invoices:create',
    'invoices:issue',
    'customers:manage',
    'catalog:manage',
    'quotations:manage',
    'adjustments:create',
    'adjustments:approve',
    'payments:record',
    'payments:reverse',
    'purchases:manage',
    'expenses:manage',
    'daybook:manage',
    'daybook:approve',
    'reports:view',
    'audit:view',
    'venue:view_schedule',
    'venue:manage',
    'venue:view_profitability',
    'venue:website_manage',
  ]),
  CASHIER: new Set<Permission>([
    'dashboard:view_financials',
    'dashboard:view_operations',
    'invoices:read',
    'invoices:create',
    'invoices:issue',
    'customers:manage',
    'quotations:manage',
    'payments:record',
    'daybook:manage',
    'venue:view_schedule',
  ]),
  KITCHEN_EVENT_STAFF: new Set<Permission>([
    'dashboard:view_operations',
    'venue:view_schedule',
  ]),
};

export function hasPermission(role: TenantRole | null, permission: Permission): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role].has(permission);
}

export function hasModule(ctx: Pick<AuthContext, 'enabledModules'>, moduleKey: ModuleKey): boolean {
  return ctx.enabledModules.has(moduleKey);
}

export function extractClientIp(req: Request): string | null {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) {
    const first = fwd.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  return realIp || null;
}

/**
 * Verifies same-origin for state-changing HTTP requests (CSRF protection).
 */
export function verifyCsrfOrigin(req: Request): NextResponse | null {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return null;

  const origin = req.headers.get('origin');
  if (!origin) return null; // Non-browser clients / same-origin fetch without Origin

  const allowedOrigin = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
  try {
    const reqUrl = new URL(origin);
    const hostHeader = req.headers.get('host');
    const allowedUrl = new URL(allowedOrigin);
    if (reqUrl.host === allowedUrl.host || (hostHeader && reqUrl.host === hostHeader)) {
      return null;
    }
  } catch {
    // malformed origin header
  }

  return NextResponse.json({ error: 'Cross-origin request rejected' }, { status: 403 });
}

export async function requireApiAuth(): Promise<
  { ctx: AuthContext; error: null } | { ctx: null; error: NextResponse }
> {
  const ctx = await getAuthContext();
  if (!ctx || ctx.mfaPending) {
    return {
      ctx: null,
      error: NextResponse.json({ error: 'Authentication required' }, { status: 401 }),
    };
  }
  if (ctx.isShowcaseUser) {
    let method: string | null = null;
    let pathname: string | null = null;
    try {
      const h = await headers();
      method = h.get('x-dx-http-method')?.toUpperCase() ?? null;
      pathname = h.get('x-dx-pathname') ?? null;
    } catch {
      // Called outside Next.js request context (e.g., direct unit/integration test)
    }
    if (pathname && SHOWCASE_BLOCKED_PREFIXES.some((p) => pathname!.startsWith(p))) {
      return {
        ctx: null,
        error: NextResponse.json(
          { error: 'This resource is restricted for the Client Showcase account.' },
          { status: 403 },
        ),
      };
    }
    if (
      method &&
      !['GET', 'HEAD', 'OPTIONS'].includes(method) &&
      pathname !== '/api/auth/logout'
    ) {
      return {
        ctx: null,
        error: NextResponse.json(
          { error: 'Client Showcase account is read-only to protect shared demonstration data.' },
          { status: 403 },
        ),
      };
    }
  }
  return { ctx, error: null };
}

export function requireTenantContext(
  ctx: AuthContext,
): { tenantId: string; role: TenantRole; error: null } | { tenantId: null; role: null; error: NextResponse } {
  if (!ctx.tenantId || !ctx.role) {
    return {
      tenantId: null,
      role: null,
      error: NextResponse.json({ error: 'No active business workspace' }, { status: 403 }),
    };
  }
  return { tenantId: ctx.tenantId, role: ctx.role, error: null };
}

export function requireApiPermission(ctx: AuthContext, permission: Permission): NextResponse | null {
  if (!hasPermission(ctx.role, permission)) {
    return NextResponse.json(
      { error: 'Insufficient permissions for this action' },
      { status: 403 },
    );
  }
  return null;
}

export function requireApiModule(ctx: AuthContext, moduleKey: ModuleKey): NextResponse | null {
  if (!ctx.enabledModules.has(moduleKey)) {
    return NextResponse.json(
      { error: `Module '${moduleKey}' is not enabled for this workspace` },
      { status: 403 },
    );
  }
  return null;
}

export async function requireApiPlatformAdmin(): Promise<
  { ctx: AuthContext; error: null } | { ctx: null; error: NextResponse }
> {
  const auth = await requireApiAuth();
  if (auth.error) return auth;
  if (!auth.ctx.isPlatformAdmin) {
    return {
      ctx: null,
      error: NextResponse.json({ error: 'Platform administrator access required' }, { status: 403 }),
    };
  }
  if (auth.ctx.mfaRequired && !auth.ctx.mfaEnabled) {
    return {
      ctx: null,
      error: NextResponse.json(
        {
          error: 'Mandatory TOTP MFA enrollment is required before accessing Platform Administration APIs.',
          mfaEnrollmentRequired: true,
        },
        { status: 403 },
      ),
    };
  }
  return auth;
}
