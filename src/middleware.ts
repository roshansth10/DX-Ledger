import { NextResponse, type NextRequest } from 'next/server';

/**
 * Stamps authoritative HTTP method and pathname headers on incoming API requests
 * (overwriting any client-supplied headers) so server-side authorization guards
 * can reliably enforce read-only Showcase account policies.
 */
export function middleware(req: NextRequest) {
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-dx-http-method', req.method.toUpperCase());
  requestHeaders.set('x-dx-pathname', req.nextUrl.pathname);

  return NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
}

export const config = {
  matcher: ['/api/:path*'],
};
