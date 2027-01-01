'use client';

import { formatINR, upiLink, type UpiAppId, type UpiClaimStateDTO, type UpiDirectDTO } from '@atlease/shared';
import { useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/client';

const APPS: ReadonlyArray<{ id: UpiAppId; name: string }> = [
  { id: 'gpay', name: 'GPay' },
  { id: 'phonepe', name: 'PhonePe' },
  { id: 'paytm', name: 'Paytm' },
  { id: 'any', name: 'Other UPI app' },
];
const primary = 'w-full rounded-xl bg-[#1F2266] px-4 py-3.5 text-base font-bold text-white hover:bg-[#191b55] disabled:opacity-50';
const messageOf = (err: unknown) => (err instanceof ApiError ? err.message : 'Please try again.');

/** `/v1/public/pay/<t>` or `/v1/public/invites/<t>/payment` -> this site's photo upload. */
function proofPath(base: string): string {
  const [, kind, token] = /\/(pay|invites)\/([^/]+)/.exec(base) ?? [];
  return `/api/pay-proof/${kind === 'pay' ? 'pay' : 'invite'}/${token ?? ''}`;
}

async function sendScreenshot(base: string, file: File): Promise<void> {
  const res = await fetch(proofPath(base), { method: 'POST', headers: { 'Content-Type': file.type }, body: file });
  if (res.ok) return;
  const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  throw new ApiError(res.status, 'UPLOAD_FAILED', json?.error?.message ?? 'The screenshot could not be sent.');
}

/** Pay straight to the hostel's UPI ID in the tenant's own app, then say so. The hostel approves it. */
export function UpiPay({ base, upi, amount, reload }: { base: string; upi: UpiDirectDTO; amount: number; reload: () => Promise<void> }) {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(upi.vpa);
      setCopied(true);
    } catch {
      setError(`Could not copy. The UPI ID is ${upi.vpa}`);
    }
  };

  const paid = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post<UpiClaimStateDTO>(`${base}/upi`);
      // The payment is already reported; a photo that fails can be added on the next screen.
      if (file) await sendScreenshot(base, file).catch(() => undefined);
      await reload();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="grid gap-4 rounded-2xl bg-white p-5">
      <div className="grid gap-2">
        <p className="font-bold text-[#16194A]">1. Choose your app and pay {formatINR(amount)}</p>
        <div className="grid grid-cols-2 gap-2">
          {APPS.map((a) => (
            <a
              key={a.id}
              href={upiLink(a.id, upi, amount)}
              className="rounded-xl border-2 border-slate-200 px-3 py-3.5 text-center font-bold text-[#16194A] hover:border-[#1F2266]">
              {a.name}
            </a>
          ))}
        </div>
        <div className="flex items-center justify-between gap-3 rounded-xl bg-[#EEF1F9] p-3">
          <span className="min-w-0 text-sm break-words text-slate-700">
            App did not open? Pay to <b>{upi.vpa}</b> ({upi.payeeName}) and write <b>{upi.note}</b> in the note.
          </span>
          <button type="button" onClick={() => void copy()} className="shrink-0 rounded-lg bg-white px-3 py-2 text-sm font-bold text-[#1F2266]">
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>

      <div className="grid gap-2">
        <p className="font-bold text-[#16194A]">2. Come back here after paying</p>
        <label className="grid gap-1 text-sm text-slate-600">
          Payment screenshot (optional)
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="w-full rounded-xl border border-slate-300 p-2.5 text-sm"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
        <button type="button" className={primary} disabled={busy} onClick={() => void paid()}>
          {busy ? 'Sending…' : 'I have paid'}
        </button>
        <p className="text-sm text-slate-500">Press this only after the money has left your account. Your hostel checks its bank and then sends your receipt.</p>
      </div>
      {error ? <p className="rounded-xl bg-red-50 p-3 text-red-700">{error}</p> : null}
    </section>
  );
}

/** After "I have paid": waiting for the hostel. Checks by itself, so the receipt appears without a refresh. */
export function UpiWaiting({ base, claim, reload }: { base: string; claim: UpiClaimStateDTO; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const check = () => {
      if (document.visibilityState === 'visible') void reload();
    };
    const timer = setInterval(check, 30_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [reload]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await reload();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="grid gap-3 rounded-2xl border-2 border-amber-200 bg-amber-50 p-5 text-amber-900">
      <p className="text-lg font-bold">Waiting for your hostel to confirm {formatINR(claim.amount)}</p>
      <p>You told us you paid. Your hostel checks its bank account and approves it; then your receipt appears here. Please do not pay again.</p>
      {claim.hasScreenshot ? <p className="font-semibold">Screenshot sent.</p> : null}
      <label className="grid gap-1 text-sm">
        {claim.hasScreenshot ? 'Send a different screenshot' : 'Add the payment screenshot (optional)'}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={busy}
          className="w-full rounded-xl border border-amber-300 bg-white p-2.5 text-sm"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void run(() => sendScreenshot(base, file));
          }}
        />
      </label>
      <button
        type="button"
        disabled={busy}
        className="justify-self-start text-sm font-semibold underline disabled:opacity-50"
        onClick={() => {
          if (window.confirm('Have you not paid yet? This removes the message to your hostel.')) void run(() => api.post(`${base}/upi/cancel`));
        }}>
        I pressed it by mistake, I have not paid
      </button>
      {error ? <p className="rounded-xl bg-red-50 p-3 text-red-700">{error}</p> : null}
    </section>
  );
}
