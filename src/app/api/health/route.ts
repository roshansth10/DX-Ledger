import { NextResponse } from 'next/server';
import { pingDatabase } from '@/db';

export async function GET() {
  try {
    await pingDatabase();
    return NextResponse.json({ status: 'ok', database: 'connected', timestamp: new Date().toISOString() });
  } catch {
    return NextResponse.json({ status: 'degraded', database: 'unreachable' }, { status: 503 });
  }
}
