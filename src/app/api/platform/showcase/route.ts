import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { and, count, eq, gt, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, withPlatformAdminTx } from '@/db';
import { tenantMemberships, tenants, userSessions, users } from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';
import { hashPassword } from '@/lib/auth/password';
import { extractClientIp, requireApiPlatformAdmin, verifyCsrfOrigin } from '@/lib/auth/guards';

const postSchema = z.object({
  action: z.enum(['rotate_password', 'toggle_active', 'revoke_sessions']),
  userId: z.string().uuid().optional(),
});

function generateReadablePassword(): string {
  // 18-char high-entropy password suitable for sharing privately during sales demos
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*';
  const bytes = crypto.randomBytes(18);
  let out = '';
  for (let i = 0; i < 18; i++) {
    out += chars[bytes[i]! % chars.length];
  }
  return out;
}

export async function GET() {
  const auth = await requireApiPlatformAdmin();
  if (auth.error) return auth.error;

  const db = getDb();
  const showcaseUsers = await withPlatformAdminTx(auth.ctx.userId, async (tx) => {
    const rows = await tx
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        isActive: users.isActive,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
        tenantId: tenantMemberships.tenantId,
        tenantSlug: tenants.slug,
        tenantName: tenants.displayName,
        role: tenantMemberships.role,
      })
      .from(users)
      .leftJoin(tenantMemberships, eq(tenantMemberships.userId, users.id))
      .leftJoin(tenants, eq(tenants.id, tenantMemberships.tenantId))
      .where(eq(users.isShowcaseUser, true));

    const results = [];
    for (const r of rows) {
      const [sess] = await db
        .select({ c: count() })
        .from(userSessions)
        .where(
          and(
            eq(userSessions.userId, r.id),
            isNull(userSessions.revokedAt),
            gt(userSessions.expiresAt, new Date()),
          ),
        );
      results.push({
        id: r.id,
        email: r.email,
        fullName: r.fullName,
        isActive: r.isActive,
        lastLoginAt: r.lastLoginAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
        workspaceSlug: r.tenantSlug ?? null,
        workspaceName: r.tenantName ?? null,
        role: r.role ?? null,
        activeSessions: Number(sess?.c ?? 0),
      });
    }
    return results;
  });

  return NextResponse.json({ accounts: showcaseUsers });
}

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  const auth = await requireApiPlatformAdmin();
  if (auth.error) return auth.error;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = postSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }

  const db = getDb();
  const targets = await db
    .select({ id: users.id, email: users.email, isActive: users.isActive })
    .from(users)
    .where(
      parsed.data.userId
        ? and(eq(users.id, parsed.data.userId), eq(users.isShowcaseUser, true))
        : eq(users.isShowcaseUser, true),
    )
    .limit(1);

  const target = targets[0];
  if (!target) {
    return NextResponse.json({ error: 'Showcase account not found' }, { status: 404 });
  }

  const ip = extractClientIp(req);

  if (parsed.data.action === 'revoke_sessions') {
    await db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(userSessions.userId, target.id), isNull(userSessions.revokedAt)));
    await withPlatformAdminTx(auth.ctx.userId, async (tx) => {
      await writeAuditLog(tx, {
        tenantId: null,
        actorUserId: auth.ctx.userId,
        action: 'SHOWCASE_SESSIONS_REVOKED',
        entityType: 'user',
        entityId: target.id,
        metadata: { email: target.email },
        ipAddress: ip,
      });
    });
    return NextResponse.json({ ok: true });
  }

  if (parsed.data.action === 'toggle_active') {
    const nextActive = !target.isActive;
    await db
      .update(users)
      .set({ isActive: nextActive, updatedAt: new Date() })
      .where(eq(users.id, target.id));
    if (!nextActive) {
      await db
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(userSessions.userId, target.id), isNull(userSessions.revokedAt)));
    }
    await withPlatformAdminTx(auth.ctx.userId, async (tx) => {
      await writeAuditLog(tx, {
        tenantId: null,
        actorUserId: auth.ctx.userId,
        action: nextActive ? 'SHOWCASE_ENABLED' : 'SHOWCASE_DISABLED',
        entityType: 'user',
        entityId: target.id,
        metadata: { email: target.email },
        ipAddress: ip,
      });
    });
    return NextResponse.json({ ok: true, isActive: nextActive });
  }

  // rotate_password
  const newPassword = generateReadablePassword();
  const pwHash = await hashPassword(newPassword);
  await db
    .update(users)
    .set({ passwordHash: pwHash, updatedAt: new Date() })
    .where(eq(users.id, target.id));
  await db
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(userSessions.userId, target.id), isNull(userSessions.revokedAt)));
  await withPlatformAdminTx(auth.ctx.userId, async (tx) => {
    await writeAuditLog(tx, {
      tenantId: null,
      actorUserId: auth.ctx.userId,
      action: 'SHOWCASE_PASSWORD_ROTATED',
      entityType: 'user',
      entityId: target.id,
      metadata: { email: target.email },
      ipAddress: ip,
    });
  });

  // Returned ONCE over TLS so admin can share privately; never stored or logged plaintext
  return NextResponse.json({ ok: true, email: target.email, newPassword });
}
