import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';

/** Contact details shown on the policy pages. Change them here. */
export const LEGAL = {
  brand: 'atLease',
  /** The company that owns and runs atLease. */
  company: 'Allied Business Management Pvt. Ltd.',
  /** Short form shown under the logo. */
  companyShort: 'Allied Business Management',
  email: 'atlease8@gmail.com',
  phone: '+91 72240 58393',
  phoneHref: 'tel:+917224058393',
  whatsapp: 'https://wa.me/917224058393',
  website: 'https://www.atlease.co.in',
  updated: '24 December 2026',
} as const;

/** Shared look for Privacy, Refund and Terms: navy header, readable text, links between them. */
export function LegalPage({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col bg-white text-[#16194A]">
      <header className="bg-[#1F2266] text-white">
        <nav className="mx-auto flex max-w-4xl items-center justify-between px-5 py-3.5">
          <Link href="/" className="flex items-center gap-2.5">
            <Image src="/logo-white.png" alt="" width={20} height={24} />
            <span className="flex flex-col leading-none">
              <span className="text-lg font-extrabold">
                at<span className="text-[#FCD34D]">Lease</span>
              </span>
              <span className="mt-1 text-[10px] font-medium tracking-wide text-white/70">by {LEGAL.companyShort}</span>
            </span>
          </Link>
          <Link href="/" className="text-sm font-semibold text-white/80 hover:text-white">
            ← Home
          </Link>
        </nav>
        <div className="mx-auto max-w-4xl px-5 pb-10 pt-6">
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">{title}</h1>
          <p className="mt-2 text-white/75">Last updated: {LEGAL.updated}</p>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl px-5 py-10">
        <p className="text-lg text-slate-700">{intro}</p>
        <div className="legal mt-8 grid gap-8">{children}</div>
        <div className="mt-12 rounded-2xl bg-[#EEF1F9] p-6">
          <p className="font-bold">Questions?</p>
          <p className="mt-1 text-slate-700">
            Write to us at{' '}
            <a className="font-semibold text-[#4F57D6] underline" href={`mailto:${LEGAL.email}`}>
              {LEGAL.email}
            </a>{' '}
            or call / WhatsApp{' '}
            <a className="font-semibold text-[#4F57D6] underline" href={LEGAL.phoneHref}>
              {LEGAL.phone}
            </a>
            . We reply within 2 working days.
          </p>
        </div>
      </main>

      <footer className="border-t border-slate-200">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-center gap-x-6 gap-y-2 px-5 py-6 text-sm text-slate-500">
          <Link href="/privacy" className="hover:text-[#1F2266]">
            Privacy policy
          </Link>
          <Link href="/refund" className="hover:text-[#1F2266]">
            Refund & cancellation
          </Link>
          <Link href="/terms" className="hover:text-[#1F2266]">
            Terms of use
          </Link>
          <span>
            © {LEGAL.brand} · A product of {LEGAL.company}
          </span>
        </div>
      </footer>
    </div>
  );
}

/** A numbered section with a heading. */
export function Section({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6">
      <h2 className="text-xl font-bold">{title}</h2>
      <div className="mt-3 grid gap-3 leading-relaxed text-slate-700">{children}</div>
    </section>
  );
}

export function List({ items }: { items: ReactNode[] }) {
  return (
    <ul className="grid list-disc gap-1.5 pl-6">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}
