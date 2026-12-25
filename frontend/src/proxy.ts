import { NextResponse, type NextRequest } from 'next/server';
import { ADMIN_LOGIN_PATH, ADMIN_PATH } from './lib/admin-path';

// Same names as the refresh cookies in lib/bff.ts. Proxy code should not import server helpers.
const WEB_SESSION_COOKIE = 'atl_web_rt';
const ADMIN_SESSION_COOKIE = 'atl_admin_rt';

/** Sends visitors without a session to the right login page, and logged-in visitors past it. */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname === ADMIN_PATH || pathname.startsWith(`${ADMIN_PATH}/`)) {
    const signedIn = request.cookies.has(ADMIN_SESSION_COOKIE);
    if (pathname === ADMIN_LOGIN_PATH) {
      return signedIn ? NextResponse.redirect(new URL(ADMIN_PATH, request.url)) : NextResponse.next();
    }
    return signedIn ? NextResponse.next() : NextResponse.redirect(new URL(ADMIN_LOGIN_PATH, request.url));
  }

  // WhatsApp template and chat pages: super admin only. Without the admin session it looks like no page is
  // there, so the address does not lead anyone to the admin panel.
  const adminOnly = ['/wabatemplate', '/wachat'];
  if (adminOnly.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return request.cookies.has(ADMIN_SESSION_COOKIE) ? NextResponse.next() : new NextResponse('Not found', { status: 404 });
  }

  const signedIn = request.cookies.has(WEB_SESSION_COOKIE);
  if (pathname.startsWith('/dashboard') && !signedIn) return NextResponse.redirect(new URL('/login', request.url));
  if (pathname === '/login' && signedIn) return NextResponse.redirect(new URL('/dashboard', request.url));
  return NextResponse.next();
}

// Next.js needs literal strings here: keep '/pubhhpv4fw' in step with ADMIN_PATH.
export const config = { matcher: ['/dashboard/:path*', '/login', '/pubhhpv4fw', '/pubhhpv4fw/:path*', '/wabatemplate', '/wabatemplate/:path*', '/wachat', '/wachat/:path*'] };
