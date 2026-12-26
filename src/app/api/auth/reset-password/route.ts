import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db';
import { userSessions, users } from '@/db/schema';
import { hashPassword } from '@/lib/auth/password';
import { consumeAuthToken } from '@/lib/auth/tokens';
import { verifyCsrfOrigin } from '@/lib/auth/guards';

const resetSchema = z.object({
  token: z.string().min(32).max(200),
  password: z.string().min(10, 'Password must be at least 10 characters').max(128),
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
  const parsed = resetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid request' },
      { status: 400 },
    );
  }

  const consumed = await consumeAuthToken(parsed.data.token, 'PASSWORD_RESET');
  if (!consumed) {
    return NextResponse.json({ error: 'Reset link is invalid, expired, or already used.' }, { status: 400 });
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const db = getDb();
  await db
    .update(users)
    .set({ passwordHash, updatedAt: new Date() })
    .where(eq(users.id, consumed.userId));

  // Revoke every existing session for this user on password reset
  await db
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(eq(userSessions.userId, consumed.userId));

  return NextResponse.json({ ok: true, redirectTo: '/login' });
}
