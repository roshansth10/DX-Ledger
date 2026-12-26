import { NextResponse } from 'next/server';
import { revokeCurrentSession } from '@/lib/auth/session';
import { verifyCsrfOrigin } from '@/lib/auth/guards';

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  await revokeCurrentSession();
  return NextResponse.json({ ok: true });
}
