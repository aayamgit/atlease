import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: { default: 'atLease Admin', template: '%s · atLease Admin' },
  robots: { index: false, follow: false, nocache: true },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-1 flex-col">{children}</div>;
}
