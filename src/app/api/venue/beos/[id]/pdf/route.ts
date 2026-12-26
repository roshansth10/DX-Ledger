import { NextResponse } from 'next/server';
import { requireApiAuth, requireApiModule, requireTenantContext } from '@/lib/auth/guards';
import { generateBeoPdf, type BeoDepartment } from '@/modules/venue/beos';

const VALID_DEPTS = new Set<BeoDepartment>(['all', 'kitchen', 'decoration', 'floor', 'management']);

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth();
  if (auth.error) return auth.error;
  const t = requireTenantContext(auth.ctx);
  if (t.error) return t.error;
  const modErr = requireApiModule(auth.ctx, 'venue_banquet');
  if (modErr) return modErr;

  const { id } = await context.params;
  const url = new URL(req.url);
  const deptParam = (url.searchParams.get('dept') ?? 'all') as BeoDepartment;
  const dept: BeoDepartment = VALID_DEPTS.has(deptParam) ? deptParam : 'all';

  const buf = await generateBeoPdf({ tenantId: t.tenantId, userId: auth.ctx.userId }, id, dept);
  if (!buf) return NextResponse.json({ error: 'BEO not found' }, { status: 404 });

  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="beo-${dept}-${id.slice(0, 8)}.pdf"`,
    },
  });
}
