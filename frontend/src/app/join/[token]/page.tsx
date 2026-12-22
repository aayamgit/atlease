import { Suspense } from 'react';
import JoinForm from './join-form';

/** /join/<token>: the tenant's admission form from the link the hostel sent. */
export default function JoinPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-[#EEF1F9]">
          <header className="rounded-b-[28px] bg-[#1F2266] px-5 pb-6 pt-6 text-white">
            <div className="mx-auto max-w-2xl text-xl font-semibold">Admission form</div>
          </header>
          <p className="py-10 text-center text-slate-500">Loading…</p>
        </main>
      }>
      <JoinForm />
    </Suspense>
  );
}
