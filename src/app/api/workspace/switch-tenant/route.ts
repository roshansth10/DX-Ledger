import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db';
import { userSessions } from '@/db/schema';
import { requireApiAuth, verifyCsrfOrigin } from '@/lib/auth/guards';

const schema = z.object({
  tenantId: z.string().uuid(),
});

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;

  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  if (auth.ctx.isShowcaseUser) {
    return NextResponse.json(
      { error: 'Client Showcase account is restricted to its isolated workspace.' },
      { status: 403 },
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
    return NextResponse.json({ error: 'Invalid workspace ID' }, { status: 400 });
  }

  const allowed = auth.ctx.workspaces.find((w) => w.tenantId === parsed.data.tenantId);
  if (!allowed) {
    return NextResponse.json({ error: 'You do not have access to that workspace' }, { status: 403 });
  }

  const db = getDb();
  await db
    .update(userSessions)
    .set({ activeTenantId: allowed.tenantId })
    .where(eq(userSessions.id, auth.ctx.sessionId));

  return NextResponse.json({ ok: true, tenantId: allowed.tenantId, displayName: allowed.displayName });
}
