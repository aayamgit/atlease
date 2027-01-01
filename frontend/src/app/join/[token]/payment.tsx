'use client';

import {
  formatINR,
  PAYMENT_MODE_LABELS,
  ROLE_LABELS,
  type CashRequestDTO,
  type GatewayOrderResultDTO,
  type InvitePaymentDTO,
  type ReceiptDTO,
  OTP_LENGTH,
} from '@atlease/shared';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/client';
import { UpiPay, UpiWaiting } from './upi-pay';

const input =
  'w-full rounded-xl border border-slate-300 bg-white px-3.5 py-3 text-base text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#1F2266] focus:ring-2 focus:ring-[#DFE6FC] disabled:bg-slate-100';
const primary =
  'w-full rounded-xl bg-[#1F2266] px-4 py-3.5 text-base font-bold text-white hover:bg-[#191b55] disabled:opacity-50';

type Method = 'online' | 'cash';

const dayTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/**
 * Used after the admission form and from rent reminder links; `base` is the API path of the page.
 * After the form: pay online through Cashfree, or in cash to the owner or a staff member, who
 * confirms with the OTP sent to their phone (the tenant types it in here).
 */
export function InvitePayment({ base }: { base: string }) {
  const [page, setPage] = useState<InvitePaymentDTO | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [method, setMethod] = useState<Method | null>(null);
  const [amountText, setAmountText] = useState<string | null>(null);
  const [collectorId, setCollectorId] = useState<string | null>(null);
  const [request, setRequest] = useState<CashRequestDTO | null>(null);
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paid, setPaid] = useState<{ amount: number; receiptNumber: string } | null>(null);

  const load = useCallback(
    () =>
      api
        .get<InvitePaymentDTO>(base)
        .then(setPage)
        .catch((err: unknown) => setLoadError(err instanceof ApiError ? err.message : 'The payment page could not be opened.')),
    [base],
  );

  // Ask Cashfree first, so a payment just made already shows as paid. Again whenever the tenant
  // comes back to this tab from a UPI app, because not every app returns to the page by itself.
  useEffect(() => {
    let backFromCashfree = new URLSearchParams(window.location.search).has('paid');
    const check = async () => {
      const result = await api.post<GatewayOrderResultDTO | null>(`${base}/cashfree-link/check`).catch(() => null);
      if (backFromCashfree && result?.status === 'paid' && result.receipt) {
        setPaid(result.receipt);
        setMethod(null);
        backFromCashfree = false;
      } else if (backFromCashfree && result?.status === 'active' && result.lastAttempt?.status === 'FAILED') {
        setError(result.lastAttempt.message ?? 'The payment was not completed.');
      }
      await load();
    };
    void check();
    const onReturn = () => {
      if (document.visibilityState !== 'visible') return;
      backFromCashfree = true;
      void check();
    };
    document.addEventListener('visibilitychange', onReturn);
    return () => document.removeEventListener('visibilitychange', onReturn);
  }, [base, load]);

  if (loadError) return <p className="rounded-2xl bg-white p-5 text-center text-slate-600">{loadError}</p>;
  if (!page) return <p className="py-6 text-center text-slate-500">Loading payment…</p>;

  const collector = page.collectors.find((c) => c.id === (collectorId ?? page.collectors[0]?.id)) ?? null;
  const amountShown = amountText ?? (page.outstanding > 0 ? String(page.outstanding / 100) : '');
  const amount = Number(amountShown) > 0 ? Math.round(Number(amountShown) * 100) : 0;
  // Cashfree first; paying straight to the hostel's number or UPI ID is there when it does not work.
  const online = Boolean(page.upi) || page.onlinePayments;
  const claim = page.outstanding > 0 ? page.upiClaim : null;
  const waitingOtp = method === 'cash' && request !== null && collector?.id === collectorId;

  const finished = async (receipt: { amount: number; receiptNumber: string }) => {
    setPaid(receipt);
    setMethod(null);
    setRequest(null);
    setOtp('');
    setAmountText(null);
    await load();
  };

  /** Goes to Cashfree's own page, which opens the phone's UPI apps; it sends the tenant back here. */
  const payOnline = async () => {
    setBusy(true);
    setError(null);
    try {
      const { url } = await api.post<{ url: string }>(`${base}/cashfree-link`);
      window.location.href = url;
      // Stays busy while the browser leaves; a tenant who comes back with Back can press again.
      setTimeout(() => setBusy(false), 8_000);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Payment could not be started.');
      setBusy(false);
      if (err instanceof ApiError && (err.code === 'ALREADY_PAID' || err.code === 'PAY_LINKS_OFF')) await load();
    }
  };

  const cashNext = async () => {
    if (!collector) return;
    if (amount <= 0) {
      setError('Enter the amount you paid.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (waitingOtp && request) {
        const receipt = await api.post<ReceiptDTO>(`${base}/cash-confirm`, {
          amount,
          collectorId: collector.id,
          confirmationId: request.confirmationId,
          otp: otp.trim(),
        });
        await finished(receipt);
        return;
      }
      const req = await api.post<CashRequestDTO>(`${base}/cash-request`, { amount, collectorId: collector.id });
      setCollectorId(collector.id);
      setRequest(req);
      setOtp('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const resetOtp = () => {
    setRequest(null);
    setOtp('');
  };

  return (
    <div className="grid gap-4">
      {paid ? (
        <div className="rounded-2xl border-2 border-green-200 bg-green-50 p-5 text-center">
          <p className="text-3xl">✅</p>
          <p className="mt-2 text-lg font-bold text-green-800">Payment received</p>
          <p className="mt-1 text-green-800">
            {formatINR(paid.amount)} · Receipt {paid.receiptNumber}
          </p>
          {page.memberCode ? (
            <p className="mt-2 text-green-900">
              Your member ID: <span className="font-bold">{page.memberCode}</span>
            </p>
          ) : null}
        </div>
      ) : null}

      <section className="grid gap-2 rounded-2xl bg-white p-5 shadow-[0_6px_20px_rgba(31,34,102,0.07)]">
        <p className="text-sm text-slate-500">To pay now</p>
        <p className={`text-3xl font-extrabold ${page.outstanding > 0 ? 'text-red-600' : 'text-green-700'}`}>{formatINR(page.outstanding)}</p>
        {page.lines.map((l) => (
          <div key={l.label} className="flex items-center justify-between border-t border-slate-100 pt-2 text-slate-700">
            <span>{l.label}</span>
            <span className="font-semibold">{formatINR(l.amount)}</span>
          </div>
        ))}
        {page.outstanding === 0 ? <p className="text-green-700">Nothing to pay right now. Thank you!</p> : null}
      </section>

      {claim?.status === 'pending' ? <UpiWaiting base={base} claim={claim} reload={load} /> : null}
      {claim?.status === 'rejected' ? (
        <p className="rounded-2xl bg-red-50 p-4 text-red-800">
          Your hostel did not find the {formatINR(claim.amount)} UPI payment you told us about. If money left your account, show them the payment; otherwise
          please pay below.
        </p>
      ) : null}

      {page.outstanding > 0 && claim?.status !== 'pending' ? (
        <>
          <p className="text-lg font-bold text-[#16194A]">How are you paying?</p>
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                { value: 'online', title: 'Online', hint: 'GPay, PhonePe, any UPI app', icon: '💳' },
                { value: 'cash', title: 'Cash', hint: 'Paid in hand at the hostel', icon: '💵' },
              ] as const
            ).map((m) => {
              // Online stays off until the super admin adds this hostel's Cashfree keys.
              const off = m.value === 'online' && !online;
              return (
                <button
                  key={m.value}
                  type="button"
                  disabled={off}
                  onClick={() => {
                    setMethod(m.value);
                    setError(null);
                  }}
                  className={`rounded-2xl border-2 p-4 text-center disabled:cursor-not-allowed disabled:opacity-45 ${
                    method === m.value ? 'border-[#1F2266] bg-[#DFE6FC]' : 'border-slate-200 bg-white'
                  }`}>
                  <span className="text-3xl">{m.icon}</span>
                  <span className="mt-1 block font-bold text-[#16194A]">{m.title}</span>
                  <span className="block text-xs text-slate-500">{off ? 'Not available yet' : m.hint}</span>
                </button>
              );
            })}
          </div>
          {!online ? (
            <p className="text-sm text-slate-500">{page.hostelName} does not take online payments yet. Please pay in cash at the hostel.</p>
          ) : null}

          {method === 'online' && page.onlinePayments ? (
            <section className="grid gap-3 rounded-2xl bg-white p-5">
              <p className="text-slate-600">
                Pay the full {formatINR(page.outstanding)} with PhonePe, GPay, Paytm or any UPI app, securely through Cashfree. Your receipt is made as soon as
                the payment goes through.
              </p>
              <button type="button" className={primary} disabled={busy} onClick={() => void payOnline()}>
                {busy ? 'Opening…' : `Pay ${formatINR(page.outstanding)} online`}
              </button>
            </section>
          ) : null}
          {method === 'online' && page.upi && !page.onlinePayments ? <UpiPay base={base} upi={page.upi} amount={page.outstanding} reload={load} /> : null}
          {method === 'online' && page.upi && page.onlinePayments ? (
            <details className="grid gap-3">
              <summary className="cursor-pointer rounded-2xl bg-white p-4 font-semibold text-[#1F2266]">
                Online button not working? Pay to our {page.upi.phone ? 'mobile number' : 'UPI ID'}
              </summary>
              <div className="mt-3">
                <UpiPay base={base} upi={page.upi} amount={page.outstanding} reload={load} />
              </div>
            </details>
          ) : null}

          {method === 'cash' ? (
            <section className="grid gap-3 rounded-2xl bg-white p-5">
              <label className="grid gap-1.5">
                <span className="text-sm font-semibold text-slate-700">Amount paid (₹)</span>
                <input
                  className={input}
                  inputMode="decimal"
                  value={amountShown}
                  onChange={(e) => {
                    setAmountText(e.target.value.replace(/[^\d.]/g, ''));
                    resetOtp();
                  }}
                />
              </label>
              <p className="text-sm font-semibold text-slate-700">Who did you give the cash to?</p>
              {page.collectors.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    if (c.id !== collectorId) resetOtp();
                    setCollectorId(c.id);
                  }}
                  className={`flex items-center gap-3 rounded-xl border-2 p-3 text-left ${
                    c.id === collector?.id ? 'border-[#1F2266] bg-[#DFE6FC]' : 'border-slate-200 bg-white'
                  }`}>
                  <span className={`h-4 w-4 rounded-full border-2 ${c.id === collector?.id ? 'border-[#1F2266] bg-[#1F2266]' : 'border-slate-400'}`} />
                  <span>
                    <span className="block font-bold text-[#16194A]">{c.name}</span>
                    <span className="block text-xs text-slate-500">{ROLE_LABELS[c.role]}</span>
                  </span>
                </button>
              ))}

              {waitingOtp && request ? (
                <div className="grid gap-2 rounded-xl bg-[#EEF1F9] p-4">
                  <p className="text-slate-700">
                    An OTP was sent to {request.collectorName} ({request.phoneMasked}). Ask them for it and type it here. Your cash is recorded only
                    with their OTP.
                  </p>
                  <input
                    className={input}
                    inputMode="numeric"
                    maxLength={OTP_LENGTH}
                    placeholder={`${OTP_LENGTH}-digit OTP`}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, OTP_LENGTH))}
                  />
                  <button type="button" className="justify-self-start text-sm font-semibold text-[#1F2266]" onClick={resetOtp}>
                    Send a new OTP
                  </button>
                </div>
              ) : null}

              <button
                type="button"
                className={primary}
                disabled={busy || !collector || (waitingOtp && otp.length !== OTP_LENGTH)}
                onClick={() => void cashNext()}>
                {busy ? 'Please wait…' : waitingOtp ? 'Confirm payment' : collector ? `Send OTP to ${collector.name.split(' ')[0]}` : 'Choose who has the cash'}
              </button>
            </section>
          ) : null}

          {error ? <p className="rounded-xl bg-red-50 p-3 text-red-700">{error}</p> : null}
          <p className="text-center text-sm text-slate-500">You can also pay later at the hostel or in the atLease app.</p>
        </>
      ) : null}

      {page.receipts.length > 0 ? (
        <section className="grid gap-2 rounded-2xl bg-white p-5">
          <p className="font-bold text-[#16194A]">Your payments</p>
          {page.receipts.map((r) => (
            <div key={r.id} className="flex items-center justify-between border-t border-slate-100 pt-2">
              <span>
                <span className="block font-semibold text-slate-800">{r.receiptNumber}</span>
                <span className="block text-xs text-slate-500">
                  {PAYMENT_MODE_LABELS[r.mode]} · {dayTime(r.paidAt)}
                </span>
              </span>
              <span className="font-bold text-green-700">{formatINR(r.amount)}</span>
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}
