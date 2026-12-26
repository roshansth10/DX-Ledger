import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db';
import { users } from '@/db/schema';
import { hashPassword } from '@/lib/auth/password';
import { consumeAuthToken, verifyAuthToken } from '@/lib/auth/tokens';
import { verifyCsrfOrigin } from '@/lib/auth/guards';

const acceptSchema = z.object({
  token: z.string().min(32).max(200),
  password: z.string().min(10, 'Password must be at least 10 characters').max(128),
});

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get('token') ?? '';
  const valid = await verifyAuthToken(token, 'INVITATION');
  if (!valid) {
    return NextResponse.json({ valid: false, error: 'Invitation link is invalid or has expired.' }, { status: 404 });
  }
  return NextResponse.json({
    valid: true,
    email: valid.email,
    fullName: valid.fullName,
    expiresAt: valid.expiresAt.toISOString(),
  });
}

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = acceptSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid request' },
      { status: 400 },
    );
  }

  const consumed = await consumeAuthToken(parsed.data.token, 'INVITATION');
  if (!consumed) {
    return NextResponse.json({ error: 'Invitation link is invalid, expired, or already used.' }, { status: 400 });
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const db = getDb();
  await db
    .update(users)
    .set({ passwordHash, isActive: true, updatedAt: new Date() })
    .where(eq(users.id, consumed.userId));

  return NextResponse.json({ ok: true, redirectTo: '/login' });
}
