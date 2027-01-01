import type { Metadata } from 'next';
import { ContactDetails, SitePage, type SiteParams } from '../site';

export const metadata: Metadata = { title: { absolute: 'Contact us' } };

export default function SiteContact({ params }: { params: SiteParams }) {
  return (
    <SitePage params={params}>
      {(site) => (
        <div className="mx-auto max-w-3xl px-5 py-10">
          <h1 className="text-3xl font-extrabold">Contact us</h1>
          <p className="mt-2 mb-6 text-slate-600">Call or visit us about rooms, rent, a payment or a refund.</p>
          <ContactDetails site={site} />
        </div>
      )}
    </SitePage>
  );
}
