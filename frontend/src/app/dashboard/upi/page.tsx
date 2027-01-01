'use client';

import { formatINR, formatPhone, type ReceiptDTO, type UpiClaimDTO } from '@atlease/shared';
import { useState } from 'react';
import { api, ApiError, useApi } from '@/lib/client';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Tenants who say they paid to the hostel's UPI ID. The owner checks the bank, then approves. */
export default function UpiPaymentsPage() {
  const claims = useApi(() => api.get<UpiClaimDTO[]>('/v1/upi-claims'), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const decide = async (claim: UpiClaimDTO, approve: boolean) => {
    const question = approve
      ? `Is ${formatINR(claim.amount)} from ${claim.studentName} in your bank account? A receipt is sent at once.`
      : `${formatINR(claim.amount)} from ${claim.studentName} has not come? The bill stays unpaid and the tenant is told on their page.`;
    if (!window.confirm(question)) return;
    setBusy(claim.id);
    setMessage(null);
    try {
      if (approve) {
        const receipt = await api.post<ReceiptDTO>(`/v1/upi-claims/${claim.id}/approve`);
        setMessage({ ok: true, text: `Approved. Receipt ${receipt.receiptNumber} is on its way to ${claim.studentName}.` });
      } else {
        await api.post(`/v1/upi-claims/${claim.id}/reject`);
        setMessage({ ok: true, text: `Marked as not received. ${claim.studentName}'s bill is still unpaid.` });
      }
    } catch (err) {
      setMessage({ ok: false, text: err instanceof ApiError ? err.message : 'Please try again.' });
    } finally {
      setBusy(null);
      claims.reload();
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-3xl font-bold">UPI payments</h1>
        <p className="mt-1 text-slate-600">Open your bank or UPI app first. Approve only the money you can see there; a screenshot alone can be fake.</p>
      </div>
      {message ? <p className={`rounded-xl p-3 ${message.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{message.text}</p> : null}
      {claims.error ? <p className="text-red-600">{claims.error.message}</p> : null}
      {!claims.data && !claims.error ? <p className="text-slate-500">Loading…</p> : null}
      {claims.data?.length === 0 ? <p className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500">No payments are waiting.</p> : null}
      {claims.data?.map((c) => (
        <section key={c.id} className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-[1fr_auto]">
          <div className="grid content-start gap-1">
            <p className="text-2xl font-bold">{formatINR(c.amount)}</p>
            <p className="font-semibold">{c.studentName}</p>
            <p className="text-sm text-slate-600">
              {[c.bedLabel, c.hostelName, formatPhone(c.phone)].filter(Boolean).join(' · ')}
            </p>
            <p className="text-sm text-slate-600">
              Note in the payment: <b>{c.note}</b> · told us {when(c.createdAt)}
            </p>
            {c.outstanding < c.amount ? (
              <p className="text-sm font-semibold text-amber-700">They now owe only {formatINR(c.outstanding)}. The rest will be kept as advance.</p>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                className="rounded-lg bg-emerald-700 px-5 py-2.5 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                disabled={busy !== null}
                onClick={() => void decide(c, true)}>
                {busy === c.id ? 'Please wait…' : 'Approve'}
              </button>
              <button
                className="rounded-lg border border-red-300 px-5 py-2.5 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                disabled={busy !== null}
                onClick={() => void decide(c, false)}>
                Not received
              </button>
            </div>
          </div>
          {c.hasScreenshot ? (
            <a href={`/api/v1/upi-claims/${c.id}/screenshot`} target="_blank" rel="noreferrer">
              {/* Private photo behind the owner's login, so next/image cannot fetch it. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/v1/upi-claims/${c.id}/screenshot`} alt={`Payment screenshot from ${c.studentName}`} className="max-h-64 rounded-xl border border-slate-200" />
            </a>
          ) : (
            <p className="text-sm text-slate-400">No screenshot</p>
          )}
        </section>
      ))}
    </div>
  );
}
