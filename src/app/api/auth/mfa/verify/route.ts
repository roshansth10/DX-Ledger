import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db';
import { userMfaTotp, userSessions } from '@/db/schema';
import { getAuthContext } from '@/lib/auth/session';
import { hashRecoveryCode, verifyTotpCode } from '@/lib/auth/totp';
import { verifyCsrfOrigin } from '@/lib/auth/guards';

const schema = z.object({
  code: z.string().min(6).max(16),
});

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Enter a valid 6-digit authenticator code' }, { status: 400 });
  }

  const db = getDb();
  const rows = await db
    .select()
    .from(userMfaTotp)
    .where(eq(userMfaTotp.userId, ctx.userId))
    .limit(1);

  const mfa = rows[0];
  if (!mfa || !mfa.enabledAt) {
    return NextResponse.json({ error: 'MFA is not enabled for this account' }, { status: 400 });
  }

  const input = parsed.data.code.trim();
  let verified = verifyTotpCode(mfa.secretEncrypted, input);

  // Check one-time recovery code fallback
  if (!verified && input.length >= 8) {
    const hashed = hashRecoveryCode(input);
    const idx = mfa.recoveryCodesHashes.indexOf(hashed);
    if (idx >= 0) {
      verified = true;
      const remaining = [...mfa.recoveryCodesHashes];
      remaining.splice(idx, 1);
      await db
        .update(userMfaTotp)
        .set({ recoveryCodesHashes: remaining })
        .where(eq(userMfaTotp.userId, ctx.userId));
    }
  }

  if (!verified) {
    return NextResponse.json({ error: 'Invalid verification code' }, { status: 401 });
  }

  await db
    .update(userSessions)
    .set({ mfaVerifiedAt: new Date() })
    .where(eq(userSessions.id, ctx.sessionId));

  return NextResponse.json({
    ok: true,
    redirectTo: ctx.isPlatformAdmin && !ctx.tenantId ? '/platform-admin' : '/',
  });
}
