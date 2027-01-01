import { formatPhone, type PublicSiteDTO } from '@atlease/shared';
import { cacheLife } from 'next/cache';
import { notFound } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { API_URL } from '@/lib/bff';

export type SiteParams = Promise<{ mode: string; slug: string }>;

async function loadSite(slug: string): Promise<PublicSiteDTO | null> {
  'use cache';
  cacheLife('minutes');
  const res = await fetch(`${API_URL}/v1/public/sites/${encodeURIComponent(slug)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Website data not available (${res.status})`);
  return ((await res.json()) as { data: PublicSiteDTO }).data;
}

/** Where the links start: nothing on its own address, /<slug> on the main website, or the preview. */
const BASES: Record<string, (slug: string) => string> = {
  live: () => '',
  main: (slug) => `/${slug}`,
  preview: (slug) => `/site/preview/${slug}`,
};

export async function getSite(params: SiteParams): Promise<{ site: PublicSiteDTO; base: string; main: boolean }> {
  const { mode, slug } = await params;
  const base = Object.hasOwn(BASES, mode) ? BASES[mode] : undefined;
  if (!base || !/^[a-z0-9-]{1,40}$/.test(slug)) notFound();
  const site = await loadSite(slug);
  if (!site) notFound();
  return { site, base: base(slug), main: mode === 'main' };
}

export const POWERED_BY = 'Powered by atLease : Hostel/PG management app';

/** Full page with the business's name on top and its policy links below. */
function Frame({ site, base, main, children }: { site: PublicSiteDTO; base: string; main: boolean; children: ReactNode }) {
  const home = main ? '/' : base || '/';
  const links = [
    ['Home', home],
    ['Contact us', `${base}/contact`],
    ['Terms & conditions', `${base}/terms`],
    ['Refunds & cancellations', `${base}/refund`],
    ['Privacy policy', `${base}/privacy`],
  ] as const;
  return (
    <div className="flex flex-1 flex-col bg-white text-[#16194A]">
      <header className="bg-[#1F2266] text-white">
        <nav className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-5 py-4">
          <a href={home}>
            <span className="block text-xl font-extrabold">{site.name}</span>
            {main ? <span className="block text-sm font-semibold text-[#FCD34D]">{POWERED_BY}</span> : null}
          </a>
          <a href={`${base}/contact`} className="rounded-lg bg-[#FCD34D] px-4 py-2 text-sm font-bold text-[#1F2266]">
            Contact us
          </a>
        </nav>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-slate-200 bg-[#F5F6FB]">
        <div className="mx-auto grid max-w-5xl gap-4 px-5 py-8 text-sm text-slate-600">
          <nav className="flex flex-wrap gap-x-6 gap-y-2">
            {links.map(([label, href]) => (
              <a key={label} href={href} className="font-medium hover:text-[#1F2266] hover:underline">
                {label}
              </a>
            ))}
          </nav>
          <p>Online payments on this website are processed securely by Cashfree Payments.</p>
          <p>
            © {site.name}. Website and payments software by{' '}
            <a href="https://www.atlease.co.in" className="underline">
              atLease
            </a>
            .
          </p>
        </div>
      </footer>
    </div>
  );
}

type SitePageProps = { params: SiteParams; children: (site: PublicSiteDTO, base: string, main: boolean) => ReactNode };

async function SiteContent({ params, children }: SitePageProps) {
  const { site, base, main } = await getSite(params);
  return (
    <Frame site={site} base={base} main={main}>
      {children(site, base, main)}
    </Frame>
  );
}

/** Loads the website, then draws one page of it inside the frame. */
export function SitePage({ params, children }: SitePageProps) {
  return (
    <Suspense fallback={<p className="py-16 text-center text-slate-500">Loading…</p>}>
      <SiteContent params={params}>{children}</SiteContent>
    </Suspense>
  );
}

export function ContactDetails({ site }: { site: PublicSiteDTO }) {
  return (
    <div className="grid gap-4">
      {site.hostels.map((h) => (
        <address key={h.id} className="grid gap-1 rounded-2xl border border-slate-200 p-5 text-slate-700 not-italic">
          <b className="text-lg text-[#16194A]">{h.name}</b>
          {h.address ? <span>{h.address}</span> : null}
          {h.phones.map((p) => (
            <a key={p} href={`tel:${p}`} className="font-semibold text-[#4F57D6]">
              {formatPhone(p)}
            </a>
          ))}
        </address>
      ))}
      {site.email ? (
        <p className="text-slate-700">
          Email:{' '}
          <a href={`mailto:${site.email}`} className="font-semibold text-[#4F57D6]">
            {site.email}
          </a>
        </p>
      ) : null}
    </div>
  );
}

/** A policy page: title, its points, then how to reach the hostel. */
export function PolicyPage({ site, title, sections }: { site: PublicSiteDTO; title: string; sections: ReadonlyArray<readonly [string, string[]]> }) {
  return (
    <div className="mx-auto max-w-3xl px-5 py-10">
      <h1 className="text-3xl font-extrabold">{title}</h1>
      {sections.map(([heading, lines]) => (
        <section key={heading} className="mt-8 grid gap-3 leading-relaxed text-slate-700">
          <h2 className="text-xl font-bold text-[#16194A]">{heading}</h2>
          {lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </section>
      ))}
      <h2 className="mt-10 mb-4 text-xl font-bold">Contact</h2>
      <ContactDetails site={site} />
    </div>
  );
}
