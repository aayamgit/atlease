'use client';

import { formatINR, type DashboardSummaryDTO, type SessionInfoDTO } from '@atlease/shared';
import { api, useApi } from '@/lib/client';

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-3xl font-bold">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export default function OverviewPage() {
  const me = useApi(() => api.get<SessionInfoDTO>('/v1/auth/me'), []);
  const summary = useApi(() => api.get<DashboardSummaryDTO>('/v1/dashboard/summary'), []);
  const membership = me.data?.memberships.find((m) => m.id === me.data?.activeMembershipId);
  const data = summary.data;

  return (
    <div className="flex flex-col gap-8">
      <div>
        <p className="text-sm text-slate-500">{membership?.organization.name ?? ' '}</p>
        <h1 className="text-3xl font-bold">Overview</h1>
      </div>

      {summary.error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-red-700">
          {summary.error.message}{' '}
          <button className="underline" onClick={summary.reload}>
            Try again
          </button>
        </div>
      ) : !data ? (
        <p className="text-slate-500">Loading…</p>
      ) : data.hostelCount === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8">
          <h2 className="text-lg font-semibold">No hostels yet</h2>
          <p className="mt-1 text-slate-600">Add your hostels, floors and rooms from the Atlease mobile app. They show up here right away.</p>
        </div>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
            <Stat label="Occupancy" value={`${data.occupancyPct}%`} />
            <Stat label="Vacant beds" value={data.beds.available} hint={`of ${data.beds.total} beds`} />
            <Stat label="Active students" value={data.students.active} />
            <Stat label="Reserved beds" value={data.beds.reserved} />
            <Stat label="Admissions this month" value={data.admissionsThisMonth} />
            <Stat label="Checkouts in 30 days" value={data.checkoutsNext30Days} />
          </section>

          {data.finance && (
            <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <Stat label="Collected this month" value={formatINR(data.finance.collected)} />
              <Stat label="Pending fees" value={formatINR(data.finance.pending)} />
              <Stat
                label="Overdue"
                value={formatINR(data.finance.overdueAmount)}
                hint={`${data.finance.overdueStudents} students · see Collections`}
              />
            </section>
          )}

          <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-medium">Hostel</th>
                  <th className="px-5 py-3 font-medium">Beds</th>
                  <th className="px-5 py-3 font-medium">Occupied</th>
                  <th className="px-5 py-3 font-medium">Vacant</th>
                  <th className="px-5 py-3 font-medium">Reserved</th>
                  <th className="px-5 py-3 font-medium">Occupancy</th>
                </tr>
              </thead>
              <tbody>
                {data.hostels.map((h) => (
                  <tr key={h.id} className="border-b border-slate-100 last:border-0">
                    <td className="px-5 py-3">
                      <span className="font-medium">{h.name}</span> <span className="text-slate-400">{h.code}</span>
                    </td>
                    <td className="px-5 py-3">{h.beds.total}</td>
                    <td className="px-5 py-3">{h.beds.occupied + h.beds.notice}</td>
                    <td className="px-5 py-3">{h.beds.available}</td>
                    <td className="px-5 py-3">{h.beds.reserved}</td>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <div className="h-2 w-28 overflow-hidden rounded-full bg-slate-100">
                          <div className="h-2 rounded-full bg-teal-600" style={{ width: `${h.occupancyPct}%` }} />
                        </div>
                        {h.occupancyPct}%
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}
