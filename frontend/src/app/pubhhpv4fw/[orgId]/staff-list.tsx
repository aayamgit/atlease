'use client';

import { formatPhone, ROLE_LABELS, type PlatformStaffDTO, type Role } from '@atlease/shared';
import { adminApi as api } from '@/lib/admin-client';
import { useApi } from '@/lib/client';
import { shortDate } from '../display';

/** Staff who work in one hostel, including those given every hostel. */
export function StaffList({ orgId, hostelId }: { orgId: string; hostelId: string }) {
  const staff = useApi(
    () => api.get<PlatformStaffDTO[]>(`/v1/platform/organizations/${orgId}/staff?hostelId=${hostelId}`),
    [orgId, hostelId],
  );

  if (staff.error) return <p className="text-sm text-red-600">{staff.error.message}</p>;
  if (!staff.data) return <p className="text-sm text-slate-500">Loading staff…</p>;
  if (!staff.data.length) return <p className="text-sm text-slate-500">No staff added for this hostel.</p>;

  return (
    <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
      {staff.data.map((s) => {
        const code = s.memberCodes.find((c) => c.hostelId === hostelId)?.code;
        return (
          <li key={s.id} className="grid gap-1 px-3 py-2.5 text-sm sm:grid-cols-[1.4fr_1fr_1fr] sm:gap-3">
            <span>
              <span className="font-semibold">{s.name ?? 'Unnamed'}</span>
              <a className="block text-xs text-slate-500 hover:underline" href={`tel:${s.phone}`}>
                {formatPhone(s.phone)}
                {code ? ` · ${code}` : ''}
              </a>
            </span>
            <span className="text-xs text-slate-600">
              {ROLE_LABELS[s.role as Role] ?? s.role}
              {s.designation ? ` · ${s.designation}` : ''}
              <span className="block text-slate-500">{s.hostelAccess === 'all' ? 'All hostels' : 'This hostel'}</span>
            </span>
            <span className="text-xs text-slate-600">
              {s.joiningDate ? `Joined ${shortDate(s.joiningDate)}` : `Added ${shortDate(s.addedAt)}`}
              {s.status !== 'active' ? <span className="block capitalize text-red-700">{s.status}</span> : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
