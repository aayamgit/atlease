'use client';

import { formatINR, type UpiClaimStateDTO, type UpiDirectDTO } from '@atlease/shared';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/client';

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

/** Some phone browsers refuse the clipboard API; the older way still works there. */
async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const box = document.createElement('textarea');
    box.value = text;
    box.readOnly = true;
    box.style.position = 'fixed';
    box.style.opacity = '0';
    document.body.append(box);
    box.select();
    const done = document.execCommand('copy');
    box.remove();
    if (!done) throw new Error('copy refused');
  }
}

/** The hostel's own QR: scan it from another phone, or save it and open it inside the UPI app. */
function UpiQr({ text }: { text: string }) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    QRCode.toDataURL(text, { width: 720, margin: 4, errorCorrectionLevel: 'M' })
      .then((url) => {
        if (current) setSrc(url);
      })
      .catch(() => undefined); // the UPI ID is still there to copy
    return () => {
      current = false;
    };
  }, [text]);

  if (!src) return null;
  return (
    <div className="grid justify-items-center gap-3 rounded-xl bg-[#EEF1F9] p-4">
      {/* Drawn in the browser, so there is nothing for next/image to fetch. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="QR code to pay your hostel" className="w-full max-w-60 rounded-xl" />
      <a href={src} download="hostel-payment-qr.png" className="w-full rounded-xl border-2 border-[#1F2266] bg-white px-4 py-3 text-center font-bold text-[#1F2266]">
        Save QR
      </a>
      <p className="text-sm text-slate-600">
        On this phone: save the QR, open your UPI app&apos;s scanner and choose the QR from your gallery. Or scan it from another phone.
      </p>
    </div>
  );
}

/**
 * Pay straight to the hostel's UPI ID in the tenant's own app, then say so. The hostel approves it.
 * The ID is copied by hand: payments opened from a plain UPI link failed in GPay, PhonePe and Paytm
 * ("The receiver is not accepting payments on this UPI ID"), while pasting the same ID works.
 */
export function UpiPay({ base, upi, amount, reload }: { base: string; upi: UpiDirectDTO; amount: number; reload: () => Promise<void> }) {
  const [copied, setCopied] = useState(false);
  const [steps, setSteps] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);

  const payTo = upi.phone ?? upi.vpa;
  const what = upi.phone ? 'mobile number' : 'UPI ID';
  const where = upi.phone ? 'To mobile number' : 'To UPI ID';

  const copy = async () => {
    try {
      await copyText(payTo);
      setCopied(true);
      setSteps(true);
    } catch {
      setError(`Could not copy. The ${what} is ${payTo}`);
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
      {upi.payUrl ? (
        <div className="grid gap-2 border-b border-slate-200 pb-4">
          <a href={upi.payUrl} className={`${primary} text-center`}>
            Pay online with Cashfree
          </a>
          <p className="text-sm text-slate-600">Check the amount on Cashfree&apos;s page before you pay. Then come back here and press I have paid.</p>
          <p className="pt-2 font-semibold text-slate-700">Or pay to our {upi.phone ? 'mobile number' : 'UPI ID'}:</p>
        </div>
      ) : null}
      <div className="grid gap-2">
        <p className="font-bold text-[#16194A]">1. Copy the {what}{upi.qr ? ', or use the QR' : ''}</p>
        <div className="grid gap-3 rounded-xl bg-[#EEF1F9] p-4">
          <div>
            <p className="text-xl font-bold break-all text-[#16194A]">{payTo}</p>
            <p className="text-sm text-slate-600">{upi.payeeName}</p>
          </div>
          <button type="button" onClick={() => void copy()} className="w-full rounded-xl border-2 border-[#1F2266] bg-white px-4 py-3 font-bold text-[#1F2266]">
            {copied ? 'Copied ✓' : `Copy ${what}`}
          </button>
          {upi.phone ? (
            <p className="text-sm text-slate-600">
              Number not found in your app? Pay to UPI ID <b className="break-all select-all">{upi.vpa}</b>
            </p>
          ) : null}
        </div>
        {upi.qr ? <UpiQr text={upi.qr} /> : null}
      </div>

      <div className="grid gap-2">
        <p className="font-bold text-[#16194A]">2. Pay {formatINR(amount)} in your UPI app</p>
        <p className="text-slate-600">
          Open GPay, PhonePe, Paytm or any UPI app. Choose <b>{where}</b> and paste it{upi.qr ? ', or scan the QR' : ''}. Pay <b>{formatINR(amount)}</b>. Write <b>{upi.note}</b> in the
          note.
        </p>
      </div>

      <div className="grid gap-2">
        <p className="font-bold text-[#16194A]">3. Come back here after paying</p>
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

      {steps ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-5" role="dialog" aria-modal="true" aria-labelledby="upi-steps">
          <div className="grid w-full max-w-sm gap-4 rounded-2xl bg-white p-5">
            <div>
              <p id="upi-steps" className="text-xl font-bold text-[#16194A]">
                {upi.phone ? 'Mobile number' : 'UPI ID'} copied ✓
              </p>
              <p className="font-semibold break-all text-slate-600">{payTo}</p>
            </div>
            <ol className="grid list-decimal gap-2 pl-5 text-slate-700">
              <li>Open PhonePe, GPay or Paytm.</li>
              <li>
                Choose <b>{where}</b> and paste{upi.phone ? '.' : ', then press Verify.'}
              </li>
              <li>
                Check that the name is <b>{upi.payeeName}</b>, then pay <b>{formatINR(amount)}</b>. Write <b>{upi.note}</b> in the note.
              </li>
              <li>
                Come back to this page and press <b>I have paid</b>.
              </li>
            </ol>
            <button type="button" autoFocus className={primary} onClick={() => setSteps(false)}>
              OK
            </button>
          </div>
        </div>
      ) : null}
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
