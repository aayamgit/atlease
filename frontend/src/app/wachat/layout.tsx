import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'WhatsApp chat · atLease Admin',
  robots: { index: false, follow: false, nocache: true },
};

export default function WaChatLayout({ children }: { children: React.ReactNode }) {
  return <div className="flex h-dvh flex-col overflow-hidden">{children}</div>;
}
