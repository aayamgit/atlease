'use client';

import {
  formatPhone,
  type OrgStatus,
  type PaginatedResponse,
  type PlatformOrgListItemDTO,
  type PlatformStatsDTO,
} from '@atlease/shared';
import { useEffect, useState } from 'react';
import { AdminBrand } from './brand';
import { LogoutButton } from '@/components/logout-button';
import { adminApi as api } from '@/lib/admin-client';
import { ADMIN_PATH, ADMIN_API, ADMIN_LOGIN_PATH } from '@/lib/admin-path';
import { useApi } from '@/lib/client';

import Link from 'next/link';
import { shortDate, StatusBadge } from './display';

const PAGE_SIZE = 25;

function Stat({ label, value, path }: { path: string; label: string; value: number | string }) {
  return (
    <div className="relative rounded-2xl border border-slate-200 bg-white p-4 shadow-xs first:border-[#1F2266] first:bg-[#1F2266] first:text-white">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="absolute right-4 bottom-5 size-6 opacity-70 sm:size-7"><path d={path} /></svg>
      <p className="text-sm font-medium opacity-80">{label}</p>
      <p className="mt-1 text-3xl font-bold tabular-nums pr-7 wrap-anywhere">{value}</p>
    </div>
  );
}

export default function OrganizationsPage() {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<OrgStatus | ''>('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const stats = useApi(() => api.get<PlatformStatsDTO>('/v1/platform/stats'), []);
  const list = useApi(() => {
    const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
    if (query) params.set('q', query);
    if (status) params.set('status', status);
    return api.page<PaginatedResponse<PlatformOrgListItemDTO>>(`/v1/platform/organizations?${params.toString()}`);
  }, [query, status, page]);

  const total = list.data?.meta.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const refresh = () => {
    stats.reload();
    list.reload();
  };

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-[#F5F6FB] text-[#16194A] [&_button:enabled]:cursor-pointer">
      <header className="bg-[#1F2266] text-white [&_button]:border-white/30 [&_button:hover]:bg-white/10">
        <div className="mx-auto flex max-w-7xl items-center px-4 py-4 sm:px-6">
          <AdminBrand />
          <div className="ml-auto flex items-center gap-2">
            <Link href="/wachat" className="rounded-lg border border-white/30 px-3 py-1.5 text-sm hover:bg-white/10">WhatsApp chat</Link>
            <Link href="/wabatemplate" className="rounded-lg border border-white/30 px-3 py-1.5 text-sm hover:bg-white/10">WhatsApp templates</Link>
            <LogoutButton endpoint={`${ADMIN_API}/auth/logout`} afterLogout={ADMIN_LOGIN_PATH} />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Platform overview</h1>
          <button onClick={refresh} className="flex items-center gap-2 rounded-lg bg-[#FCD34D] px-3 py-2 text-sm font-semibold hover:bg-amber-300">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 10a8 8 0 1 0-1 7M20 4v6h-6"/></svg>
            Refresh
          </button>
        </div>
        {stats.error && <p role="alert" className="text-red-700">{stats.error.message}</p>}
        {stats.data && (
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat path="M4 21V3h11v18M15 9h5v12M2 21h20M8 7h3M8 11h3M8 15h3" label="Businesses" value={stats.data.organizations.total} />
            <Stat path="M12 3a9 9 0 1 0 .01 0M12 7v5l4 2" label="On trial" value={stats.data.organizations.trial} />
            <Stat path="M12 3a9 9 0 1 0 .01 0M8 12l3 3 5-6" label="Active (paid)" value={stats.data.organizations.active} />
            <Stat path="M12 3a9 9 0 1 0 .01 0M9 9v6M15 9v6" label="Suspended" value={stats.data.organizations.suspended} />
            <Stat path="M3 11l9-8 9 8M5 10v11h14V10M10 21v-7h4v7" label="Hostels" value={stats.data.hostels} />
            <Stat path="M3 5v15M3 16h18v4M21 16v-5H11v5M7 9a2 2 0 1 0 .01 0" label="Beds" value={stats.data.beds} />
            <Stat path="M2 9l10-5 10 5-10 5zM6 12v5q6 5 12 0v-5M22 9v7" label="Students living" value={stats.data.activeStudents} />
            <Stat path="M9 4a4 4 0 1 0 .01 0M2 21a7 7 0 0 1 14 0M16 4a4 4 0 0 1 0 8M17 15q5 0 5 6" label="Users" value={stats.data.users} />
          </section>
        )}

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center">
            <h2 className="mr-auto text-lg font-bold">Hostel businesses {list.data && <span className="ml-1 rounded-full bg-indigo-50 px-2 py-1 text-sm">{total}</span>}</h2>
            <input type="search" aria-label="Search business or hostel"
              className="min-w-0 text-sm sm:w-64 rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-indigo-600"
              placeholder="Search business or hostel"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select aria-label="Filter by status"
              className="text-sm rounded-lg border border-slate-300 bg-white px-3 py-2"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as OrgStatus | '');
                setPage(1);
              }}>
              <option value="">All statuses</option>
              <option value="trial">Trial</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          {list.error ? (
            <p className="text-red-600">{list.error.message}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm max-lg:block max-lg:[&_tbody]:block max-lg:[&_thead]:sr-only">
                <thead className="border-b border-slate-200 bg-[#F5F6FB] text-xs whitespace-nowrap text-slate-600">
                  <tr>
                    <th className="px-4 py-3 font-medium">Hostel</th>
                    <th className="px-4 py-3 font-medium">Owner name</th>
                    <th className="px-4 py-3 font-medium">Contact number</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Trial ends</th>
                    <th className="px-4 py-3 font-medium">Hostels</th>
                    <th className="px-4 py-3 font-medium">Beds</th>
                    <th className="px-4 py-3 font-medium">Students</th>
                    <th className="px-4 py-3 font-medium">Joined</th>
                    <th className="px-3 py-3 text-center font-medium">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {!list.data && <tr><td colSpan={10} className="p-6 text-slate-500">Loading businesses...</td></tr>}
                  {list.data?.data.map((o) => (
                    <tr
                      key={o.id}
                      className="max-lg:grid max-lg:grid-cols-2 max-lg:py-2 max-lg:[&_td]:py-1.5 max-lg:[&_td]:wrap-anywhere border-b border-slate-100 last:border-0 hover:bg-slate-50">
                      <td className="px-4 py-3 max-lg:col-span-2">
                        <p className="font-semibold">{o.hostelNames[0] ?? o.name}</p>
                        {o.hostelNames.length > 1 ? (
                          <p className="text-xs text-slate-500">+{o.hostelNames.length - 1} more {o.hostelNames.length > 2 ? 'hostels' : 'hostel'}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <span className="block text-xs text-slate-500 lg:hidden">Owner name</span>
                        {o.owner?.name || '\u2014'}
                      </td>
                      <td className="px-4 py-3 lg:whitespace-nowrap">
                        <span className="block text-xs text-slate-500 lg:hidden">Contact number</span>
                        {o.owner ? formatPhone(o.owner.phone) : '\u2014'}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={o.status} />
                      </td>
                      <td className="px-4 py-3"><span className="block text-xs text-slate-500 lg:hidden">Trial ends</span>{o.status === 'trial' ? shortDate(o.trialEndsAt) : '—'}</td>
                      <td className="px-4 py-3"><span className="block text-xs text-slate-500 lg:hidden">Hostels</span>{o.hostelCount}</td>
                      <td className="px-4 py-3"><span className="block text-xs text-slate-500 lg:hidden">Beds</span>{o.bedCount}</td>
                      <td className="px-4 py-3"><span className="block text-xs text-slate-500 lg:hidden">Students</span>{o.activeStudents}</td>
                      <td className="px-4 py-3"><span className="block text-xs text-slate-500 lg:hidden">Joined</span>{shortDate(o.createdAt)}</td>
                      <td className="px-3 py-2 max-lg:col-span-2">
                        <Link href={ADMIN_PATH + '/' + o.id} aria-label={'View details for ' + o.name} title="View details"
                          className="mx-auto flex h-10 items-center justify-center gap-2 rounded-lg bg-[#1F2266] text-sm font-medium text-white hover:bg-[#343882] lg:w-10">
                          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                            <path d="M2 12Q12 -4 22 12Q12 28 2 12Z" /><circle cx="12" cy="12" r="3.5" />
                          </svg>
                          <span className="lg:hidden">View details</span>
                        </Link>
                      </td>
                    </tr>
                  ))}
                  {list.data && list.data.data.length === 0 && (
                    <tr>
                      <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                        No businesses found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {pages > 1 && <div className="flex items-center justify-between border-t border-slate-200 p-4 text-sm text-slate-600">
            <button className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-40" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </button>
            Page {page} of {pages} · {total} businesses
            <button className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-40" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
              Next
            </button>
          </div>}
        </section>
      </main>
    </div>
  );
}
