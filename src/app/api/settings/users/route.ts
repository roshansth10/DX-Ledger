import { NextResponse } from 'next/server';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { withTenantTx } from '@/db';
import { userSessions, tenantMemberships, users } from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';
import { hashPassword } from '@/lib/auth/password';
import {
  extractClientIp,
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';

const inviteSchema = z.object({
  fullName: z.string().min(2).max(150),
  email: z.string().email().max(200),
  password: z.string().min(10).max(128),
  role: z.enum(['OWNER', 'MANAGER', 'CASHIER', 'KITCHEN_EVENT_STAFF']),
});

const patchSchema = z.object({
  membershipId: z.string().uuid(),
  role: z.enum(['OWNER', 'MANAGER', 'CASHIER', 'KITCHEN_EVENT_STAFF']).optional(),
  isActive: z.boolean().optional(),
  revokeSessions: z.boolean().optional(),
});

export async function GET() {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  if (auth.ctx.isShowcaseUser) {
    return NextResponse.json({ error: 'Restricted for Client Showcase account' }, { status: 403 });
  }
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'users:manage');
  if (permErr) return permErr;

  const members = await withTenantTx({ tenantId: t.tenantId, userId: auth.ctx.userId }, async (tx) => {
    return tx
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
      .where(eq(tenantMemberships.tenantId, t.tenantId))
      .orderBy(desc(tenantMemberships.createdAt));
  });

  return NextResponse.json({ members });
}

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'users:manage');
  if (permErr) return permErr;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = inviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Please provide a valid name, email, role, and password (min 10 chars).' },
      { status: 400 },
    );
  }

  const emailLower = parsed.data.email.trim().toLowerCase();
  const pwHash = await hashPassword(parsed.data.password);

  try {
    const res = await withTenantTx({ tenantId: t.tenantId, userId: auth.ctx.userId }, async (tx) => {
      const [existingUser] = await tx
        .select({ id: users.id, fullName: users.fullName, isPlatformAdmin: users.isPlatformAdmin })
        .from(users)
        .where(eq(users.email, emailLower))
        .limit(1);

      let userId: string;
      if (existingUser) {
        if (existingUser.isPlatformAdmin) {
          return {
            ok: false as const,
            status: 400 as const,
            error: 'Platform administrator accounts cannot be added as tenant members.',
          };
        }
        const [dupMem] = await tx
          .select({ id: tenantMemberships.id })
          .from(tenantMemberships)
          .where(
            and(
              eq(tenantMemberships.tenantId, t.tenantId),
              eq(tenantMemberships.userId, existingUser.id),
            ),
          )
          .limit(1);
        if (dupMem) {
          return {
            ok: false as const,
            status: 409 as const,
            error: 'This user is already a member of this workspace.',
          };
        }
        userId = existingUser.id;
      } else {
        const [createdUser] = await tx
          .insert(users)
          .values({
            email: emailLower,
            fullName: parsed.data.fullName.trim(),
            passwordHash: pwHash,
          })
          .returning({ id: users.id });
        userId = createdUser!.id;
      }

      const [membership] = await tx
        .insert(tenantMemberships)
        .values({
          tenantId: t.tenantId,
          userId,
          role: parsed.data.role,
          isActive: true,
        })
        .returning({ id: tenantMemberships.id });

      await writeAuditLog(tx, {
        tenantId: t.tenantId,
        actorUserId: auth.ctx.userId,
        action: 'USER_ADDED_TO_WORKSPACE',
        entityType: 'tenant_membership',
        entityId: membership!.id,
        metadata: { email: emailLower, role: parsed.data.role },
        ipAddress: extractClientIp(req),
      });

      return { ok: true as const, membershipId: membership!.id, userId };
    });

    if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to add user' },
      { status: 400 },
    );
  }
}

export async function PATCH(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'users:manage');
  if (permErr) return permErr;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed' }, { status: 400 });
  }

  const res = await withTenantTx({ tenantId: t.tenantId, userId: auth.ctx.userId }, async (tx) => {
    const [target] = await tx
      .select()
      .from(tenantMemberships)
      .where(
        and(
          eq(tenantMemberships.id, parsed.data.membershipId),
          eq(tenantMemberships.tenantId, t.tenantId),
        ),
      )
      .limit(1);
    if (!target) return { ok: false as const, status: 404, error: 'Member not found' };

    const nextRole = parsed.data.role ?? target.role;
    const nextActive = parsed.data.isActive ?? target.isActive;

    // Safeguard: never demote or deactivate the last active OWNER of the workspace
    if (target.role === 'OWNER' && target.isActive && (nextRole !== 'OWNER' || !nextActive)) {
      const owners = await tx
        .select({ id: tenantMemberships.id })
        .from(tenantMemberships)
        .where(
          and(
            eq(tenantMemberships.tenantId, t.tenantId),
            eq(tenantMemberships.role, 'OWNER'),
            eq(tenantMemberships.isActive, true),
          ),
        );
      if (owners.length <= 1) {
        return {
          ok: false as const,
          status: 409,
          error: 'Cannot remove or deactivate the last active Owner in this workspace.',
        };
      }
    }

    await tx
      .update(tenantMemberships)
      .set({ role: nextRole, isActive: nextActive })
      .where(and(eq(tenantMemberships.id, target.id), eq(tenantMemberships.tenantId, t.tenantId)));

    if (!nextActive || parsed.data.revokeSessions) {
      await tx
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(userSessions.userId, target.userId),
            eq(userSessions.activeTenantId, t.tenantId),
          ),
        );
    }

    await writeAuditLog(tx, {
      tenantId: t.tenantId,
      actorUserId: auth.ctx.userId,
      action: parsed.data.revokeSessions
        ? 'USER_SESSIONS_REVOKED'
        : nextActive !== target.isActive
          ? nextActive
            ? 'USER_REACTIVATED'
            : 'USER_DEACTIVATED'
          : 'USER_ROLE_CHANGED',
      entityType: 'tenant_membership',
      entityId: target.id,
      metadata: {
        previousRole: target.role,
        nextRole,
        previousActive: target.isActive,
        nextActive,
        revokeSessions: Boolean(parsed.data.revokeSessions),
      },
      ipAddress: extractClientIp(req),
    });

    return { ok: true as const };
  });

  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return NextResponse.json(res);
}
