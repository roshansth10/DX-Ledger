import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  requireApiAuth,
  requireApiPermission,
  requireTenantContext,
  verifyCsrfOrigin,
} from '@/lib/auth/guards';
import {
  getCbmsSettingsAndQueue,
  processCbmsOutboxItem,
  saveCbmsConfiguration,
} from '@/modules/billing/cbms';

const saveSchema = z.object({
  endpointUrl: z.string().url().startsWith('https://'),
  sellerPan: z.string().trim().min(5).max(20),
  username: z.string().max(120).optional(),
  password: z.string().max(200).optional(),
  realtimeRequired: z.boolean().default(false),
});

export async function GET() {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  if (auth.ctx.isShowcaseUser) {
    return NextResponse.json({ error: 'Restricted for Client Showcase account' }, { status: 403 });
  }
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'settings:manage');
  if (permErr) return permErr;

  const data = await getCbmsSettingsAndQueue({ tenantId: t.tenantId, userId: auth.ctx.userId });
  return NextResponse.json(data);
}

export async function PUT(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'settings:manage');
  if (permErr) return permErr;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = saveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Provide a valid HTTPS endpoint and PAN.' }, { status: 400 });
  }
  await saveCbmsConfiguration({ tenantId: t.tenantId, userId: auth.ctx.userId }, parsed.data);
  return NextResponse.json({ ok: true });
}

export async function POST(req: Request) {
  const csrfErr = verifyCsrfOrigin(req);
  if (csrfErr) return csrfErr;
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const permErr = requireApiPermission(auth.ctx, 'settings:manage');
  if (permErr) return permErr;

  const outboxId = new URL(req.url).searchParams.get('retryId');
  if (!outboxId || !/^[0-9a-f-]{36}$/i.test(outboxId)) {
    return NextResponse.json({ error: 'Valid retryId required' }, { status: 400 });
  }
  const res = await processCbmsOutboxItem({
    tenantId: t.tenantId,
    userId: auth.ctx.userId,
    outboxId,
  });
  return NextResponse.json(res, { status: res.status === 'BLOCKED' ? 403 : 200 });
}
