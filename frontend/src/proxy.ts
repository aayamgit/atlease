import { NextResponse, type NextRequest } from 'next/server';
import { ADMIN_LOGIN_PATH, ADMIN_PATH } from './lib/admin-path';
import { mainHomeRoute, siteRoute, slugOfHost } from './lib/org-sites';

// Same names as the refresh cookies in lib/bff.ts. Proxy code should not import server helpers.
const WEB_SESSION_COOKIE = 'atl_web_rt';
const ADMIN_SESSION_COOKIE = 'atl_admin_rt';

/** A business's own website is handled first. Then it sends visitors without a session to the right login page, and logged-in visitors past it. */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const slug = slugOfHost(request.headers.get('host'));
  if (slug) {
    const route = siteRoute(slug, pathname);
    if (route === 'pass') return NextResponse.next();
    if (route === 'missing') return new NextResponse('Not found', { status: 404 });
    return NextResponse.rewrite(new URL(route.rewrite, request.url));
  }

  const mainHome = mainHomeRoute(pathname);
  if (mainHome) return NextResponse.rewrite(new URL(mainHome, request.url));

  // Only the rewrites above lead here; /site/preview is the one to open by hand.
  if (pathname.startsWith('/site/live') || pathname.startsWith('/site/main')) return new NextResponse('Not found', { status: 404 });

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

// Every page and API call (businesses' websites need them all), but not the built files and images.
export const config = { matcher: ['/((?!_next/|.*\\.(?:png|jpg|jpeg|svg|ico|webp|txt|xml|webmanifest)$).*)'] };
