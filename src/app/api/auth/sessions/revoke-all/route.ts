import { NextResponse } from 'next/server';
import { clearSessionCookie, revokeAllUserSessions } from '@/lib/auth/session';
import { requireApiAuth, verifyCsrfOrigin } from '@/lib/auth/guards';

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  const auth = await requireApiAuth();
  if (auth.error) return auth.error;

  await revokeAllUserSessions(auth.ctx.userId);
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
