'use client';

import { formatPhone, normalizePhone, OTP_LENGTH, type SessionInfoDTO } from '@atlease/shared';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { adminApi as api } from '@/lib/admin-client';
import { ADMIN_PATH } from '@/lib/admin-path';
import { ApiError } from '@/lib/client';

const input =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100';
const primary = 'w-full rounded-lg bg-indigo-700 px-4 py-2.5 font-semibold text-white hover:bg-indigo-800 disabled:opacity-50';

export default function AdminLoginPage() {
  const router = useRouter();
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const sendOtp = (e: FormEvent) => {
    e.preventDefault();
    const normalized = normalizePhone(phone);
    if (!normalized) {
      setError('Enter a valid mobile number');
      return;
    }
    void run(async () => {
      try {
        await api.post('/v1/auth/otp/request', { phone: normalized });
        setNotice(null);
      } catch (err) {
        // Too soon for a new OTP: the one sent a moment ago still works, so go on to typing it.
        if (!(err instanceof ApiError && err.status === 429)) throw err;
        setNotice(`${err.message} You can use the OTP sent earlier.`);
      }
      setPhone(normalized);
      setStep('otp');
    });
  };

  const verify = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      try {
        await api.post<SessionInfoDTO>('/auth/verify', { phone, code });
      } catch (err) {
        if (err instanceof ApiError && err.status === 403) {
          setStep('phone');
          setCode('');
          throw new ApiError(403, 'FORBIDDEN', `${formatPhone(phone)} does not have admin access.`);
        }
        throw err;
      }
      router.replace(ADMIN_PATH);
    });
  };

  return (
    <main className="flex flex-1 items-center justify-center px-6 py-16">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="text-2xl font-bold text-indigo-700">atLease Admin</p>
        {step === 'phone' ? (
          <form onSubmit={sendOtp} className="mt-6 flex flex-col gap-4">
            <label className="flex flex-col gap-1 text-sm font-medium text-slate-600">
              Mobile number
              <input className={input} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoFocus />
            </label>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button className={primary} disabled={busy}>
              {busy ? 'Sending…' : 'Send OTP'}
            </button>
          </form>
        ) : (
          <form onSubmit={verify} className="mt-6 flex flex-col gap-4">
            <p className="text-sm text-slate-600">OTP sent to {formatPhone(phone)}</p>
            {notice && <p className="text-sm text-amber-700">{notice}</p>}
            <input
              className={`${input} tracking-[0.5em]`}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, OTP_LENGTH))}
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
            />
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button className={primary} disabled={busy || code.length !== OTP_LENGTH}>
              {busy ? 'Checking…' : 'Verify'}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
