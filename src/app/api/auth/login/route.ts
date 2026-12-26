import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, withUserAuthTx } from '@/db';
import { tenantMemberships, tenants, userMfaTotp, users } from '@/db/schema';
import { verifyPassword } from '@/lib/auth/password';
import {
  createSession,
  isLoginThrottled,
  recordLoginAttempt,
  setSessionCookie,
} from '@/lib/auth/session';
import { extractClientIp, verifyCsrfOrigin } from '@/lib/auth/guards';

const loginSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(1).max(255),
});

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Enter a valid email and password' }, { status: 400 });
  }

  const email = parsed.data.email.trim().toLowerCase();
  const ip = extractClientIp(req);

  if (await isLoginThrottled(email, ip)) {
    return NextResponse.json(
      { error: 'Too many failed login attempts. Try again in 15 minutes.' },
      { status: 429 },
    );
  }

  const db = getDb();
  const userRows = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  const user = userRows[0];
  if (!user || !user.isActive) {
    await recordLoginAttempt(email, ip, false);
    return NextResponse.json({ error: 'Invalid email or password' }, { status: 401 });
  }

  const valid = await verifyPassword(user.passwordHash, parsed.data.password);
  if (!valid) {
    await recordLoginAttempt(email, ip, false);
    return NextResponse.json({ error: 'Invalid email or password' }, { status: 401 });
  }

  await recordLoginAttempt(email, ip, true);

  // Pick first active workspace (null for platform-only admins)
  const firstTenantId = await withUserAuthTx(user.id, async (tx) => {
    const memberships = await tx
      .select({ tenantId: tenantMemberships.tenantId, status: tenants.status })
      .from(tenantMemberships)
      .innerJoin(tenants, eq(tenants.id, tenantMemberships.tenantId))
      .where(and(eq(tenantMemberships.userId, user.id), eq(tenantMemberships.isActive, true)));
    return memberships.find((m) => m.status === 'ACTIVE')?.tenantId ?? null;
  });

  const mfaRows = await db
    .select({ enabledAt: userMfaTotp.enabledAt })
    .from(userMfaTotp)
    .where(eq(userMfaTotp.userId, user.id))
    .limit(1);
  const mfaEnabled = Boolean(mfaRows[0]?.enabledAt);

  const { rawToken, expiresAt } = await createSession({
    userId: user.id,
    activeTenantId: firstTenantId,
    ipAddress: ip,
    userAgent: req.headers.get('user-agent'),
    mfaVerified: !mfaEnabled,
  });

  await setSessionCookie(rawToken, expiresAt);

  return NextResponse.json({
    ok: true,
    mfaRequired: mfaEnabled,
    redirectTo: mfaEnabled
      ? '/login?mfa=1'
      : user.isPlatformAdmin && !firstTenantId
        ? '/platform-admin'
        : '/',
  });
}
