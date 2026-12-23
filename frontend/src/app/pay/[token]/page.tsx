import type { Metadata } from 'next';
import { Suspense } from 'react';
import PayPage from './pay-page';

export const metadata: Metadata = { title: 'Pay rent', robots: { index: false, follow: false } };

/** /pay/<token>: a tenant pays their dues from the link in a rent reminder. */
export default function PayRoute() {
  return (
    <Suspense fallback={<p className="py-10 text-center text-slate-500">Loading…</p>}>
      <PayPage />
    </Suspense>
  );
}
