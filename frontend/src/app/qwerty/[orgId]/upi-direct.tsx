'use client';

import { upiDirectSchema, type UpiDirectInput } from '@atlease/shared';
import { useState } from 'react';
import { adminApi as api } from '@/lib/admin-client';
import { ApiError, useApi } from '@/lib/client';

const field = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';

/** A hostel's own UPI ID: tenants pay to it from their link and the owner approves each payment. */
export function UpiDirect({ orgId, hostelId }: { orgId: string; hostelId: string }) {
  const path = `/v1/platform/organizations/${orgId}/hostels/${hostelId}/upi`;
  const saved = useApi(() => api.get<UpiDirectInput | null>(path), [path]);
  const [draft, setDraft] = useState<Partial<UpiDirectInput>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  if (saved.error) return <p className="text-xs text-red-600">{saved.error.message}</p>;
  if (saved.loading && saved.data === undefined) return <p className="text-xs text-slate-500">Loading…</p>;
  const form = { vpa: '', payeeName: '', qr: '', phone: '', enabled: true, ...saved.data, ...draft };

  const save = async () => {
    const parsed = upiDirectSchema.safeParse(form);
    if (!parsed.success) {
      setMessage({ ok: false, text: parsed.error.issues[0]?.message ?? 'Check the details' });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await api.put(path, parsed.data);
      setDraft({});
      saved.reload();
      setMessage({ ok: true, text: 'Saved' });
    } catch (err) {
      setMessage({ ok: false, text: err instanceof ApiError ? err.message : 'Could not save' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-3 text-sm">
      <p className="text-slate-600">
        Tenants pay straight to this UPI ID from their payment link. The owner checks the bank and approves each one in Dashboard &gt; UPI payments. While this is
        on, the link shows this instead of Cashfree.
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="grid gap-1 font-medium">
          UPI ID
          <input className={field} value={form.vpa} autoComplete="off" spellCheck={false} onChange={(e) => setDraft({ ...draft, vpa: e.target.value })} />
        </label>
        <label className="grid gap-1 font-medium">
          Account holder&apos;s name
          <input className={field} value={form.payeeName} autoComplete="off" onChange={(e) => setDraft({ ...draft, payeeName: e.target.value })} />
        </label>
      </div>
      <label className="grid gap-1 font-medium">
        Mobile number for UPI (optional)
        <input className={field} value={form.phone} inputMode="numeric" maxLength={10} autoComplete="off" onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
        <span className="font-normal text-slate-500">Tenants copy this number instead of the UPI ID. Money goes to the account this number is linked to in UPI.</span>
      </label>
      <label className="grid gap-1 font-medium">
        QR text (optional)
        <input
          className={field}
          value={form.qr}
          autoComplete="off"
          spellCheck={false}
          placeholder="upi://pay?pa=…"
          onChange={(e) => setDraft({ ...draft, qr: e.target.value })}
        />
        <span className="font-normal text-slate-500">What a QR scanner reads from the hostel&apos;s own payment QR. Tenants then see that QR. Clear it when the UPI ID changes.</span>
      </label>
      <label className="flex items-center gap-2 font-medium">
        <input type="checkbox" checked={form.enabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} />
        Take UPI payments this way
      </label>
      <button
        className="justify-self-start rounded-lg border border-indigo-700 bg-indigo-700 px-3 py-1.5 font-medium text-white disabled:opacity-50"
        disabled={busy}
        onClick={() => void save()}>
        {busy ? 'Saving…' : 'Save'}
      </button>
      {message ? <p className={`text-xs ${message.ok ? 'text-emerald-700' : 'text-red-600'}`}>{message.text}</p> : null}
    </div>
  );
}
