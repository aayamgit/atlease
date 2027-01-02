'use client';

import { formatPhone, type PaginatedResponse, type StudentListItemDTO, type StudentStatus } from '@atlease/shared';
import { useEffect, useState } from 'react';
import { api, useApi } from '@/lib/client';

const STATUS_LABEL: Record<StudentStatus, string> = {
  lead: 'Lead',
  reserved: 'Reserved',
  active: 'Active',
  on_leave: 'On leave',
  notice: 'Notice period',
  checked_out: 'Checked out',
  blacklisted: 'Blacklisted',
};
const PAGE_SIZE = 25;

export default function StudentsPage() {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<StudentStatus | ''>('active');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const list = useApi(() => {
    const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
    if (query) params.set('q', query);
    if (status) params.set('status', status);
    return api.page<PaginatedResponse<StudentListItemDTO>>(`/v1/students?${params.toString()}`);
  }, [query, status, page]);

  const total = list.data?.meta.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-3xl font-bold">Students</h1>
      <div className="flex flex-wrap gap-3">
        <input
          className="w-72 rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-teal-600"
          placeholder="Search name or phone"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="rounded-lg border border-slate-300 bg-white px-3 py-2"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as StudentStatus | '');
            setPage(1);
          }}>
          <option value="">All statuses</option>
          {Object.entries(STATUS_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {list.error ? (
        <p className="text-red-600">{list.error.message}</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="px-5 py-3 font-medium">Name</th>
                <th className="px-5 py-3 font-medium">Member ID</th>
                <th className="px-5 py-3 font-medium">Phone</th>
                <th className="px-5 py-3 font-medium">Hostel</th>
                <th className="px-5 py-3 font-medium">Bed</th>
                <th className="px-5 py-3 font-medium">Institution</th>
                <th className="px-5 py-3 font-medium">Admitted</th>
                <th className="px-5 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {list.data?.data.map((s) => (
                <tr key={s.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-5 py-3 font-medium">{s.name}</td>
                  <td className="px-5 py-3 font-mono text-xs">{s.memberCode ?? '—'}</td>
                  <td className="px-5 py-3">{formatPhone(s.phone)}</td>
                  <td className="px-5 py-3">{s.hostel?.name ?? '—'}</td>
                  <td className="px-5 py-3">{s.bedLabel ?? '—'}</td>
                  <td className="px-5 py-3">{s.institutionName ?? '—'}</td>
                  <td className="px-5 py-3">{s.admissionDate ?? '—'}</td>
                  <td className="px-5 py-3">{s.pendingInviteId ? 'Reserved (form not filled)' : STATUS_LABEL[s.status]}</td>
                </tr>
              ))}
              {list.data && list.data.data.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-slate-500">
                    No students found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center gap-3 text-sm text-slate-600">
        <button className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-40" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
          Previous
        </button>
        Page {page} of {pages} · {total} students
        <button className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-40" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
          Next
        </button>
      </div>
    </div>
  );
}
