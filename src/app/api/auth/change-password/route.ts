import { NextResponse } from 'next/server';
import { and, eq, isNull, ne } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db';
import { userSessions, users } from '@/db/schema';
import { requireApiAuth, verifyCsrfOrigin } from '@/lib/auth/guards';
import { hashPassword, verifyPassword } from '@/lib/auth/password';

const changeSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(10, 'New password must be at least 10 characters').max(128),
});

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  if (auth.ctx.isShowcaseUser) {
    return NextResponse.json(
      { error: 'Client Showcase credentials cannot be changed from this account.' },
      { status: 403 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = changeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid request' },
      { status: 400 },
    );
  }

  const db = getDb();
  const [u] = await db
    .select({ id: users.id, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, auth.ctx.userId))
    .limit(1);
  if (!u) return NextResponse.json({ error: 'Account not found' }, { status: 404 });

  const ok = await verifyPassword(u.passwordHash, parsed.data.currentPassword);
  if (!ok) {
    return NextResponse.json({ error: 'Current password is incorrect.' }, { status: 400 });
  }

  const newHash = await hashPassword(parsed.data.newPassword);
  await db
    .update(users)
    .set({ passwordHash: newHash, updatedAt: new Date() })
    .where(eq(users.id, u.id));

  // Revoke all other active sessions
  await db
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(userSessions.userId, u.id),
        ne(userSessions.id, auth.ctx.sessionId),
        isNull(userSessions.revokedAt),
      ),
    );

  return NextResponse.json({ ok: true });
}
