/**
 * Each business has its own website at <slug>.atlease.co.in, served by this same app: proxy.ts turns
 * those addresses into the pages under app/site. "preview" shows one on the main website, at
 * /site/preview/<slug>.
 */
export const MAIN_DOMAIN = process.env.MAIN_DOMAIN ?? 'atlease.co.in';
/**
 * TEMPORARY (Jan 2027): www.atlease.co.in opens this business's website instead of the atLease page
 * (app/page.tsx, unchanged). Set it to null to bring the atLease page back.
 */
export const MAIN_HOME_SLUG: string | null = 'aashiyana';

/** On the main website: '/' and '/<slug>/terms' etc. while a business's website is the home page. */
export function mainHomeRoute(pathname: string): string | null {
  if (!MAIN_HOME_SLUG) return null;
  const page = pathname === '/' ? '' : pathname.startsWith(`/${MAIN_HOME_SLUG}/`) ? pathname.slice(MAIN_HOME_SLUG.length + 2) : null;
  if (page === null || !SITE_PAGES.has(page)) return null;
  return `/site/main/${MAIN_HOME_SLUG}${page ? `/${page}` : ''}`;
}

const SITE_PAGES = new Set(['', 'contact', 'terms', 'refund', 'privacy']);

/** The business's slug when the visitor is on its website, else null (the main website). */
export function slugOfHost(host: string | null): string | null {
  const name = (host ?? '').split(':')[0]!.toLowerCase();
  const suffix = [`.${MAIN_DOMAIN}`, '.localhost'].find((s) => name.endsWith(s));
  if (!suffix) return null;
  const slug = name.slice(0, -suffix.length);
  return slug !== 'www' && /^[a-z0-9-]+$/.test(slug) ? slug : null;
}

/** Where a path on a business's website goes: one of its pages, the page itself, or nowhere (404). */
export function siteRoute(slug: string, pathname: string): { rewrite: string } | 'pass' | 'missing' {
  const page = pathname.replace(/^\/|\/$/g, '');
  if (SITE_PAGES.has(page)) return { rewrite: `/site/live/${slug}${page ? `/${page}` : ''}` };
  // Tenants' links: the admission form, rent payment and receipts, and the calls those pages make.
  const open = [/^\/(join|pay|r)\//, /^\/api\/v1\/public\//, /^\/api\/join\//, /^\/api\/site-photo\//, /^\/api\/pay-proof\//];
  return open.some((p) => p.test(pathname)) ? 'pass' : 'missing';
}
