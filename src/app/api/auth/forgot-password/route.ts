import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db';
import { users } from '@/db/schema';
import { extractClientIp, verifyCsrfOrigin } from '@/lib/auth/guards';
import { createAuthToken } from '@/lib/auth/tokens';
import { checkPublicRateLimit } from '@/lib/rate-limit';

const schema = z.object({
  email: z.string().trim().email().max(180),
});

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  const ip = extractClientIp(req) ?? 'unknown';
  const rl = await checkPublicRateLimit({
    scope: 'auth_forgot_pw',
    identifier: ip,
    maxHits: 8,
    windowSeconds: 900,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many password recovery requests. Please wait before trying again.' },
      { status: 429 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Please enter a valid work email address.' }, { status: 400 });
  }

  // Always return the same generic response so account existence is never leaked
  const db = getDb();
  const [user] = await db
    .select({
      id: users.id,
      isActive: users.isActive,
      isShowcaseUser: users.isShowcaseUser,
    })
    .from(users)
    .where(eq(users.email, parsed.data.email.toLowerCase()))
    .limit(1);

  if (user && user.isActive && !user.isShowcaseUser) {
    await createAuthToken({
      userId: user.id,
      tokenType: 'PASSWORD_RESET',
    });
  }

  return NextResponse.json({
    ok: true,
    message:
      'If an active account matches that email, a password reset link has been queued. Email delivery requires an authorized SMTP/API provider; workspace owners may also issue a fresh reset or invitation link.',
  });
}
