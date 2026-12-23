'use client';

import { formatPhone, normalizePhone, OTP_LENGTH, type LoginResponseDTO, type OtpRequestResponseDTO } from '@atlease/shared';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api, ApiError } from '@/lib/client';

type Step = 'phone' | 'otp' | 'setup' | 'student';

const input =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100';
const primary = 'w-full rounded-lg bg-teal-700 px-4 py-2.5 font-semibold text-white hover:bg-teal-800 disabled:opacity-50';

export default function LoginPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [business, setBusiness] = useState('');
  const [ownerName, setOwnerName] = useState('');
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
      setError('Enter a valid 10-digit mobile number');
      return;
    }
    void run(async () => {
      try {
        await api.post<OtpRequestResponseDTO>('/v1/auth/otp/request', { phone: normalized });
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
      const session = await api.post<Omit<LoginResponseDTO, 'accessToken' | 'refreshToken' | 'expiresIn'>>('/auth/verify', { phone, code });
      const active = session.memberships.find((m) => m.id === session.activeMembershipId);
      if (session.memberships.length === 0) setStep('setup');
      else if (active?.role === 'student' || active?.role === 'guardian') setStep('student');
      else router.replace('/dashboard');
    });
  };

  const createBusiness = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api.post('/v1/organization/onboarding', { name: business, ownerName });
      router.replace('/dashboard');
    });
  };

  const logout = () => void run(async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    setStep('phone');
    setCode('');
  });

  return (
    <main className="flex flex-1 items-center justify-center px-6 py-16">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="text-2xl font-bold text-teal-700">Atlease</p>

        {step === 'phone' && (
          <form onSubmit={sendOtp} className="mt-6 flex flex-col gap-4">
            <h1 className="text-lg font-semibold">Log in with your mobile number</h1>
            <label className="flex flex-col gap-1 text-sm font-medium text-slate-600">
              Mobile number
              <input className={input} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" inputMode="tel" autoComplete="tel" autoFocus />
            </label>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button className={primary} disabled={busy}>
              {busy ? 'Sending…' : 'Send OTP'}
            </button>
          </form>
        )}

        {step === 'otp' && (
          <form onSubmit={verify} className="mt-6 flex flex-col gap-4">
            <h1 className="text-lg font-semibold">Enter OTP</h1>
            <p className="text-sm text-slate-600">Sent to {formatPhone(phone)}</p>
            {notice && <p className="text-sm text-amber-700">{notice}</p>}
            <input
              className={`${input} tracking-[0.5em]`}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, OTP_LENGTH))}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder={'•'.repeat(OTP_LENGTH)}
              autoFocus
            />
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button className={primary} disabled={busy || code.length !== OTP_LENGTH}>
              {busy ? 'Checking…' : 'Verify'}
            </button>
            <button type="button" className="text-sm text-teal-700" onClick={() => setStep('phone')}>
              Change number
            </button>
          </form>
        )}

        {step === 'setup' && (
          <form onSubmit={createBusiness} className="mt-6 flex flex-col gap-4">
            <h1 className="text-lg font-semibold">Set up your hostel, PG or apartment</h1>
            <label className="flex flex-col gap-1 text-sm font-medium text-slate-600">
              Hostel / PG / apartment name
              <input className={input} value={business} onChange={(e) => setBusiness(e.target.value)} placeholder="e.g. Aashiyana Girls Hostel, Sai PG" autoFocus />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium text-slate-600">
              Your name
              <input className={input} value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
            </label>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button className={primary} disabled={busy}>
              {busy ? 'Creating…' : 'Continue'}
            </button>
            <p className="text-sm text-slate-500">Staff member? Ask your hostel owner to add {formatPhone(phone)}, then log in again.</p>
          </form>
        )}

        {step === 'student' && (
          <div className="mt-6 flex flex-col gap-4">
            <h1 className="text-lg font-semibold">Use the Atlease app</h1>
            <p className="text-slate-600">This website is for hostel owners and staff. Students and parents use the Atlease mobile app.</p>
            <button className={primary} onClick={logout} disabled={busy}>
              Log out
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
