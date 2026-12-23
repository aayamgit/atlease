'use client';

import { useParams } from 'next/navigation';
import { InvitePayment } from '../../join/[token]/payment';

/** The rent payment page: what is due, then cash (confirmed by OTP) or online. */
export default function PayPage() {
  const { token } = useParams<{ token: string }>();
  return (
    <main className="min-h-screen bg-[#EEF1F9]">
      <header className="rounded-b-[28px] bg-[#1F2266] px-5 pt-6 pb-6 text-white">
        <div className="mx-auto max-w-2xl">
          <p className="text-sm text-white/70">atLease</p>
          <h1 className="text-xl font-semibold">Pay your rent</h1>
        </div>
      </header>
      <div className="mx-auto max-w-2xl px-4 py-6">
        <InvitePayment base={`/v1/public/pay/${encodeURIComponent(token)}`} />
      </div>
    </main>
  );
}
