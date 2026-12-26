import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db';
import { userMfaTotp } from '@/db/schema';
import { generateTotpSetup, verifyTotpCode } from '@/lib/auth/totp';
import { requireApiAuth, verifyCsrfOrigin } from '@/lib/auth/guards';

export async function GET() {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;

  const db = getDb();
  const rows = await db
    .select({
      enabledAt: userMfaTotp.enabledAt,
      recoveryCodesHashes: userMfaTotp.recoveryCodesHashes,
    })
    .from(userMfaTotp)
    .where(eq(userMfaTotp.userId, auth.ctx.userId))
    .limit(1);

  return NextResponse.json({
    enabled: Boolean(rows[0]?.enabledAt),
    enabledAt: rows[0]?.enabledAt ?? null,
    recoveryCodesRemaining: rows[0]?.recoveryCodesHashes.length ?? 0,
  });
}

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  const auth = await requireApiAuth();
  if (auth.error) return auth.error;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const parsed = z
    .object({
      action: z.enum(['setup', 'confirm', 'disable']),
      code: z.string().optional(),
    })
    .safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }

  const db = getDb();

  if (parsed.data.action === 'setup') {
    const setup = generateTotpSetup(auth.ctx.email);
    await db
      .insert(userMfaTotp)
      .values({
        userId: auth.ctx.userId,
        secretEncrypted: setup.encryptedSecret,
        recoveryCodesHashes: setup.recoveryCodesHashes,
        enabledAt: null,
      })
      .onConflictDoUpdate({
        target: userMfaTotp.userId,
        set: {
          secretEncrypted: setup.encryptedSecret,
          recoveryCodesHashes: setup.recoveryCodesHashes,
          enabledAt: null,
        },
      });

    return NextResponse.json({
      base32Secret: setup.base32Secret,
      otpauthUrl: setup.otpauthUrl,
      recoveryCodes: setup.recoveryCodes,
    });
  }

  const rows = await db
    .select()
    .from(userMfaTotp)
    .where(eq(userMfaTotp.userId, auth.ctx.userId))
    .limit(1);
  const existing = rows[0];
  if (!existing) {
    return NextResponse.json({ error: 'MFA setup not started' }, { status: 400 });
  }

  if (!parsed.data.code || !verifyTotpCode(existing.secretEncrypted, parsed.data.code)) {
    return NextResponse.json({ error: 'Invalid 6-digit authenticator code' }, { status: 400 });
  }

  if (parsed.data.action === 'confirm') {
    await db
      .update(userMfaTotp)
      .set({ enabledAt: new Date() })
      .where(eq(userMfaTotp.userId, auth.ctx.userId));
    return NextResponse.json({ ok: true, enabled: true });
  }

  await db.delete(userMfaTotp).where(eq(userMfaTotp.userId, auth.ctx.userId));
  return NextResponse.json({ ok: true, enabled: false });
}
