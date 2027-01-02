'use client';

import {
  formatINR,
  formatPhone,
  PAYMENT_MODE_LABELS,
  todayISO,
  type CollectionsSummaryDTO,
  type DuesItemDTO,
  type PaginatedResponse,
  type PaymentMode,
  type ReceiptDTO,
} from '@atlease/shared';
import { useState } from 'react';
import { api, useApi } from '@/lib/client';

type PaymentsPage = PaginatedResponse<ReceiptDTO> & {
  totals: { count: number; amount: number; byMode: Partial<Record<PaymentMode, number>> };
};

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5">
      <p className="text-sm text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${tone ?? ''}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export default function CollectionsPage() {
  const [overdueOnly, setOverdueOnly] = useState(false);
  const summary = useApi(() => api.get<CollectionsSummaryDTO>('/v1/collections/summary'), []);
  const dues = useApi(
    () => api.page<PaginatedResponse<DuesItemDTO>>(`/v1/collections/dues?limit=100${overdueOnly ? '&overdueOnly=true' : ''}`),
    [overdueOnly],
  );
  // "Today" is read when the data loads in the browser, not while the page is prerendered.
  const payments = useApi(() => {
    const today = todayISO();
    return api.page<PaymentsPage>(`/v1/collections/payments?from=${today}&to=${today}&limit=100`);
  }, []);

  const s = summary.data;
  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-3xl font-bold">Collections</h1>

      {summary.error ? (
        <p className="text-red-600">{summary.error.message}</p>
      ) : !s ? (
        <p className="text-slate-500">Loading…</p>
      ) : (
        <section className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
          <Stat label={`Collected (${s.month})`} value={formatINR(s.collected)} tone="text-emerald-700" />
          <Stat label="Billed this month" value={formatINR(s.billed)} />
          <Stat label="Pending (all months)" value={formatINR(s.pending)} tone="text-amber-700" />
          <Stat label="Overdue" value={formatINR(s.overdueAmount)} hint={`${s.overdueStudents} students`} tone="text-red-700" />
          <Stat label="Caution money held" value={formatINR(s.cautionHeld)} hint="Refundable deposits" />
        </section>
      )}

      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-4">
          <h2 className="text-xl font-semibold">Dues</h2>
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={overdueOnly} onChange={(e) => setOverdueOnly(e.target.checked)} />
            Overdue only
          </label>
        </div>
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="px-5 py-3 font-medium">Student</th>
                <th className="px-5 py-3 font-medium">Phone</th>
                <th className="px-5 py-3 font-medium">Hostel / bed</th>
                <th className="px-5 py-3 font-medium">To pay</th>
                <th className="px-5 py-3 font-medium">Overdue</th>
                <th className="px-5 py-3 font-medium">Days late</th>
              </tr>
            </thead>
            <tbody>
              {dues.data?.data.map((d) => (
                <tr key={d.student.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-5 py-3 font-medium">{d.student.name}</td>
                  <td className="px-5 py-3">{formatPhone(d.student.phone)}</td>
                  <td className="px-5 py-3">{[d.student.hostel?.code, d.student.bedLabel].filter(Boolean).join(' · ') || '—'}</td>
                  <td className="px-5 py-3 font-semibold">{formatINR(d.outstanding)}</td>
                  <td className="px-5 py-3 text-red-700">{d.overdue > 0 ? formatINR(d.overdue) : '—'}</td>
                  <td className="px-5 py-3">{d.daysOverdue > 0 ? d.daysOverdue : '—'}</td>
                </tr>
              ))}
              {dues.data && dues.data.data.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                    No pending dues.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Collected today</h2>
        {payments.data && (
          <p className="text-sm text-slate-600">
            {formatINR(payments.data.totals.amount)} in {payments.data.totals.count} receipts
            {Object.entries(payments.data.totals.byMode).map(([mode, amount]) => ` · ${PAYMENT_MODE_LABELS[mode as PaymentMode]} ${formatINR(amount ?? 0)}`)}
          </p>
        )}
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="px-5 py-3 font-medium">Receipt</th>
                <th className="px-5 py-3 font-medium">Student</th>
                <th className="px-5 py-3 font-medium">Amount</th>
                <th className="px-5 py-3 font-medium">Mode</th>
                <th className="px-5 py-3 font-medium">Collected by</th>
                <th className="px-5 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {payments.data?.data.map((r) => (
                <tr key={r.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-5 py-3">{r.receiptNumber}</td>
                  <td className="px-5 py-3">{r.studentName}</td>
                  <td className="px-5 py-3 font-semibold">{formatINR(r.amount)}</td>
                  <td className="px-5 py-3">{PAYMENT_MODE_LABELS[r.mode]}</td>
                  <td className="px-5 py-3">{r.paidTo ?? r.collectedBy?.name ?? (r.mode === 'cashfree' ? 'Online' : '—')}</td>
                  <td className="px-5 py-3">{r.status === 'void' ? 'Cancelled' : 'Paid'}</td>
                </tr>
              ))}
              {payments.data && payments.data.data.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                    Nothing collected yet today.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
