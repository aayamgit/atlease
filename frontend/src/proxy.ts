import { NextResponse, type NextRequest } from 'next/server';

// Same name as REFRESH_COOKIE in lib/bff.ts. Proxy code should not import server helpers.
const SESSION_COOKIE = 'atl_web_rt';

/** Sends visitors without a session to the login page, and logged-in visitors past it. */
export function proxy(request: NextRequest) {
  const signedIn = request.cookies.has(SESSION_COOKIE);
  const { pathname } = request.nextUrl;
  if (pathname.startsWith('/dashboard') && !signedIn) return NextResponse.redirect(new URL('/login', request.url));
  if (pathname === '/login' && signedIn) return NextResponse.redirect(new URL('/dashboard', request.url));
  return NextResponse.next();
}

export const config = { matcher: ['/dashboard/:path*', '/login'] };
