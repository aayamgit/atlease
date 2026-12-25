import Link from 'next/link';
import { AdminBrand } from '../pubhhpv4fw/brand';
import { ADMIN_PATH } from '@/lib/admin-path';
import { WhatsAppInbox } from './inbox';

/** Super admin: live chat on the Atlease WhatsApp number. Talks to /v1/platform/whatsapp/inbox. */
export default function WaChatPage() {
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#F5F6FB] text-[#16194A] [&_button:enabled]:cursor-pointer">
      <header className="shrink-0 bg-[#1F2266] text-white">
        <div className="flex items-center gap-2 px-4 py-3 sm:px-6">
          <AdminBrand />
          <div className="ml-auto flex items-center gap-2">
            <Link href="/wabatemplate" className="hidden rounded-lg border border-white/30 px-3 py-1.5 text-sm hover:bg-white/10 sm:inline-block">Templates</Link>
            <Link href={ADMIN_PATH} className="rounded-lg border border-white/30 px-3 py-1.5 text-sm hover:bg-white/10">Back to admin</Link>
          </div>
        </div>
      </header>
      <WhatsAppInbox />
    </div>
  );
}
