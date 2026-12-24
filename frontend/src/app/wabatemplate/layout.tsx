import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'WhatsApp templates · atLease Admin',
  robots: { index: false, follow: false, nocache: true },
};

export default function WabaTemplateLayout({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-1 flex-col">{children}</div>;
}
