import { cookies } from 'next/headers';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import { getDb, withUserAuthTx } from '@/db';
import {
  tenantMemberships,
  tenantModules,
  tenants,
  userMfaTotp,
  userSessions,
  users,
  loginAttempts,
  type ModuleKey,
  type NumberFormat,
  type ComplianceMode,
  type TenantRole,
  type AdvanceTaxPolicy,
} from '@/db/schema';
import { generateOpaqueToken, sha256Hex } from '@/lib/crypto';

export const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME ?? 'dx_ledger_session';
const SESSION_DURATION_MS = 1000 * 60 * 60 * 12; // 12 hours
const MAX_LOGIN_FAILURES = 5;
const THROTTLE_WINDOW_MS = 15 * 60 * 1000;

export interface WorkspaceSummary {
  tenantId: string;
  slug: string;
  displayName: string;
  role: TenantRole;
  complianceMode: ComplianceMode;
  numberFormat: NumberFormat;
  enabledModules: ModuleKey[];
}

export interface AuthContext {
  userId: string;
  email: string;
  fullName: string;
  sessionId: string;
  isPlatformAdmin: boolean;
  isShowcaseUser: boolean;
  mfaRequired: boolean;
  mfaEnabled: boolean;
  mfaPending: boolean;
  tenantId: string | null;
  tenantSlug: string | null;
  tenantName: string | null;
  legalName: string | null;
  complianceMode: ComplianceMode;
  numberFormat: NumberFormat;
  vatRegistered: boolean;
  advanceTaxPolicy: AdvanceTaxPolicy;
  role: TenantRole | null;
  branchId: string | null;
  enabledModules: ReadonlySet<ModuleKey>;
  workspaces: WorkspaceSummary[];
}

export async function isLoginThrottled(identifier: string, ipAddress: string | null): Promise<boolean> {
  const db = getDb();
  const lowerId = identifier.toLowerCase();
  const windowStart = new Date(Date.now() - THROTTLE_WINDOW_MS);

  // Reset per-account failure window after the most recent successful login
  const lastSuccessRows = await db
    .select({ attemptedAt: loginAttempts.attemptedAt })
    .from(loginAttempts)
    .where(
      and(
        eq(loginAttempts.identifier, lowerId),
        eq(loginAttempts.succeeded, true),
        gt(loginAttempts.attemptedAt, windowStart),
      ),
    )
    .orderBy(desc(loginAttempts.attemptedAt))
    .limit(1);

  const since = lastSuccessRows[0]?.attemptedAt ?? windowStart;

  const byEmail = await db
    .select({ id: loginAttempts.id })
    .from(loginAttempts)
    .where(
      and(
        eq(loginAttempts.identifier, lowerId),
        eq(loginAttempts.succeeded, false),
        gt(loginAttempts.attemptedAt, since),
      ),
    )
    .limit(MAX_LOGIN_FAILURES);

  if (byEmail.length >= MAX_LOGIN_FAILURES) return true;

  if (ipAddress) {
    const byIp = await db
      .select({ id: loginAttempts.id })
      .from(loginAttempts)
      .where(
        and(
          eq(loginAttempts.ipAddress, ipAddress),
          eq(loginAttempts.succeeded, false),
          gt(loginAttempts.attemptedAt, since),
        ),
      )
      .limit(MAX_LOGIN_FAILURES * 2);
    if (byIp.length >= MAX_LOGIN_FAILURES * 2) return true;
  }

  return false;
}

export async function recordLoginAttempt(
  identifier: string,
  ipAddress: string | null,
  succeeded: boolean,
): Promise<void> {
  const db = getDb();
  await db.insert(loginAttempts).values({
    identifier: identifier.toLowerCase(),
    ipAddress: ipAddress ?? null,
    succeeded,
  });
}

export async function createSession(params: {
  userId: string;
  activeTenantId: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  mfaVerified?: boolean;
}): Promise<{ rawToken: string; expiresAt: Date }> {
  const db = getDb();
  const rawToken = generateOpaqueToken(32);
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

  await db.insert(userSessions).values({
    userId: params.userId,
    activeTenantId: params.activeTenantId,
    tokenHash,
    ipAddress: params.ipAddress ?? null,
    userAgent: params.userAgent ?? null,
    mfaVerifiedAt: params.mfaVerified ? new Date() : null,
    expiresAt,
  });

  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, params.userId));

  return { rawToken, expiresAt };
}

export async function setSessionCookie(rawToken: string, expiresAt: Date): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires: expiresAt,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

export async function revokeCurrentSession(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (token) {
    const db = getDb();
    await db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(eq(userSessions.tokenHash, sha256Hex(token)));
  }
  await clearSessionCookie();
}

export async function revokeAllUserSessions(userId: string): Promise<void> {
  const db = getDb();
  await db
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt)));
}

export async function getAuthContext(): Promise<AuthContext | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawToken) return null;

  const tokenHash = sha256Hex(rawToken);
  const db = getDb();

  const rows = await db
    .select({
      sessionId: userSessions.id,
      userId: userSessions.userId,
      activeTenantId: userSessions.activeTenantId,
      mfaVerifiedAt: userSessions.mfaVerifiedAt,
      expiresAt: userSessions.expiresAt,
      revokedAt: userSessions.revokedAt,
      email: users.email,
      fullName: users.fullName,
      isPlatformAdmin: users.isPlatformAdmin,
      isShowcaseUser: users.isShowcaseUser,
      mfaRequired: users.mfaRequired,
      isActive: users.isActive,
    })
    .from(userSessions)
    .innerJoin(users, eq(users.id, userSessions.userId))
    .where(eq(userSessions.tokenHash, tokenHash))
    .limit(1);

  const row = rows[0];
  if (!row || !row.isActive || row.revokedAt || row.expiresAt.getTime() < Date.now()) {
    return null;
  }

  const mfaRows = await db
    .select({ enabledAt: userMfaTotp.enabledAt })
    .from(userMfaTotp)
    .where(eq(userMfaTotp.userId, row.userId))
    .limit(1);
  const mfaEnabled = Boolean(mfaRows[0]?.enabledAt);
  const mfaPending = mfaEnabled && !row.mfaVerifiedAt;

  // Resolve memberships under user-scoped RLS
  const workspaces = await withUserAuthTx(row.userId, async (tx) => {
    const memberships = await tx
      .select({
        tenantId: tenantMemberships.tenantId,
        role: tenantMemberships.role,
        branchId: tenantMemberships.branchId,
        slug: tenants.slug,
        displayName: tenants.displayName,
        legalName: tenants.legalName,
        complianceMode: tenants.complianceMode,
        numberFormat: tenants.numberFormat,
        vatRegistered: tenants.vatRegistered,
        advanceTaxPolicy: tenants.advanceTaxPolicy,
        status: tenants.status,
      })
      .from(tenantMemberships)
      .innerJoin(tenants, eq(tenants.id, tenantMemberships.tenantId))
      .where(and(eq(tenantMemberships.userId, row.userId), eq(tenantMemberships.isActive, true)))
      .orderBy(desc(tenants.displayName));

    const results: Array<
      WorkspaceSummary & {
        branchId: string | null;
        legalName: string;
        vatRegistered: boolean;
        advanceTaxPolicy: AdvanceTaxPolicy;
      }
    > = [];

    for (const m of memberships) {
      if (m.status !== 'ACTIVE') continue;
      const mods = await tx
        .select({ moduleKey: tenantModules.moduleKey, isEnabled: tenantModules.isEnabled })
        .from(tenantModules)
        .where(eq(tenantModules.tenantId, m.tenantId));

      const enabled = mods.filter((x) => x.isEnabled).map((x) => x.moduleKey);
      results.push({
        tenantId: m.tenantId,
        slug: m.slug,
        displayName: m.displayName,
        legalName: m.legalName,
        role: m.role,
        branchId: m.branchId,
        complianceMode: m.complianceMode,
        numberFormat: m.numberFormat,
        vatRegistered: m.vatRegistered,
        advanceTaxPolicy: m.advanceTaxPolicy,
        enabledModules: enabled,
      });
    }
    return results;
  });

  const active =
    workspaces.find((w) => w.tenantId === row.activeTenantId) ?? workspaces[0] ?? null;

  return {
    userId: row.userId,
    email: row.email,
    fullName: row.fullName,
    sessionId: row.sessionId,
    isPlatformAdmin: row.isPlatformAdmin,
    isShowcaseUser: row.isShowcaseUser,
    mfaRequired: row.mfaRequired,
    mfaEnabled,
    mfaPending,
    tenantId: active?.tenantId ?? null,
    tenantSlug: active?.slug ?? null,
    tenantName: active?.displayName ?? null,
    legalName: active?.legalName ?? null,
    complianceMode: active?.complianceMode ?? 'DEMO',
    numberFormat: active?.numberFormat ?? 'SOUTH_ASIA',
    vatRegistered: active?.vatRegistered ?? false,
    advanceTaxPolicy: active?.advanceTaxPolicy ?? 'NON_TAXABLE_DEPOSIT',
    role: active?.role ?? null,
    branchId: active?.branchId ?? null,
    enabledModules: new Set<ModuleKey>(active?.enabledModules ?? []),
    workspaces: workspaces.map(({ branchId: _b, legalName: _l, vatRegistered: _v, advanceTaxPolicy: _a, ...rest }) => rest),
  };
}
