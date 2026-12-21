import { NextResponse, type NextRequest } from 'next/server';

// Same name as REFRESH_COOKIE in lib/bff.ts. Proxy code should not import server helpers.
const SESSION_COOKIE = 'atl_admin_rt';

/** Everything except the login page needs a session. */
export function proxy(request: NextRequest) {
  const signedIn = request.cookies.has(SESSION_COOKIE);
  const { pathname } = request.nextUrl;
  if (pathname === '/login') {
    return signedIn ? NextResponse.redirect(new URL('/organizations', request.url)) : NextResponse.next();
  }
  if (!signedIn) return NextResponse.redirect(new URL('/login', request.url));
  if (pathname === '/') return NextResponse.redirect(new URL('/organizations', request.url));
  return NextResponse.next();
}

export const config = { matcher: ['/', '/login', '/organizations/:path*'] };
