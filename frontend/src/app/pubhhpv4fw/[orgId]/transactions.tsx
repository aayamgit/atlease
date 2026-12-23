'use client';

import { formatINR, type HostelTransactionsDTO } from '@atlease/shared';
import { useState } from 'react';
import { adminApi as api } from '@/lib/admin-client';
import { useApi } from '@/lib/client';

const MODE_LABEL: Record<string, string> = {
  cash: 'Cash',
  upi: 'UPI',
  bank_transfer: 'Bank transfer',
  cheque: 'Cheque',
  pos: 'Card (POS)',
  cashfree: 'Online',
  other: 'Other',
};

const monthLabel = (month: string) =>
  new Date(`${month}-01T00:00:00+05:30`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** Money one hostel received, month by month: pick a month to see its receipts. */
export function Transactions({ orgId, hostelId }: { orgId: string; hostelId: string }) {
  const [month, setMonth] = useState<string | null>(null);
  const tx = useApi(() => {
    const query = month ? `?month=${month}` : '';
    return api.get<HostelTransactionsDTO>(`/v1/platform/organizations/${orgId}/hostels/${hostelId}/transactions${query}`);
  }, [orgId, hostelId, month]);

  if (tx.error) return <p className="text-sm text-red-600">{tx.error.message}</p>;
  const data = tx.data;
  if (!data) return <p className="text-sm text-slate-500">Loading transactions…</p>;

  return (
    <div className="space-y-3">
      <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Months">
        {data.months.map((m) => {
          const active = m.month === data.month;
          return (
            <button
              key={m.month}
              role="tab"
              aria-selected={active}
              onClick={() => setMonth(m.month)}
              className={`shrink-0 rounded-lg border px-3 py-1.5 text-left ${
                active ? 'border-[#1F2266] bg-[#1F2266] text-white' : 'border-slate-200 bg-white hover:bg-indigo-50'
              }`}>
              <span className="block text-xs font-semibold">{monthLabel(m.month)}</span>
              <span className={`block text-xs ${active ? 'text-white/80' : 'text-slate-500'}`}>{formatINR(m.amount)}</span>
            </button>
          );
        })}
      </div>

      <p className="text-sm">
        <span className="font-semibold">{monthLabel(data.month)}</span>
        <span className="text-slate-500">
          {' '}
          · {formatINR(data.total)} received · {data.items.filter((i) => i.status === 'success').length} receipts
        </span>
      </p>

      {data.items.length === 0 ? (
        <p className="text-sm text-slate-500">No transactions in this month.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F5F6FB] text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2 font-semibold">Date</th>
                <th className="px-3 py-2 font-semibold">Tenant</th>
                <th className="px-3 py-2 font-semibold">Receipt</th>
                <th className="px-3 py-2 font-semibold">Mode</th>
                <th className="px-3 py-2 text-right font-semibold">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.items.map((t) => {
                const voided = t.status !== 'success';
                return (
                  <tr key={t.id} className={voided ? 'text-slate-400 line-through' : undefined}>
                    <td className="px-3 py-2 text-xs whitespace-nowrap">{dateTime(t.paidAt)}</td>
                    <td className="px-3 py-2">{t.tenantName}</td>
                    <td className="px-3 py-2 text-xs">{t.receiptNumber}</td>
                    <td className="px-3 py-2 text-xs">
                      {MODE_LABEL[t.mode] ?? t.mode}
                      {t.collectedBy ? <span className="block text-slate-500">by {t.collectedBy}</span> : null}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold whitespace-nowrap">{formatINR(t.amount)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
