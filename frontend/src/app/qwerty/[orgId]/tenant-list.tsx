import { type PaginatedResponse, type PlatformTenantDTO, type PlatformOrgDetailDTO } from '@atlease/shared';
import Link from 'next/link';
import { useState } from 'react';
import { adminApi } from '@/lib/admin-client';
import { ADMIN_PATH } from '@/lib/admin-path';
import { useApi } from '@/lib/client';
import { columns, values, downloadWorkbook } from './tenant-export';

type Section = 'active' | 'deactive';
type TenantPage = PaginatedResponse<PlatformTenantDTO> & { counts: Record<Section, number> };

/** Tenants of one hostel, with search by name, phone or member ID. */
export function TenantList({ orgId, hostel }: { orgId: string; hostel: PlatformOrgDetailDTO['hostels'][number] }) {
  const hostelId = hostel.id;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const download = async () => {
    setBusy(true);
    setError('');
    try {
      await downloadWorkbook(orgId, hostel);
    } catch {
      setError('Could not download tenant details. Please retry.');
    } finally {
      setBusy(false);
    }
  };
  const [section, setSection] = useState<Section>('active');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const limit = 20;
  const list = useApi(() => {
    const params = new URLSearchParams({ page: String(page), limit: String(limit), hostelId, section });
    if (query.trim()) params.set('q', query.trim());
    return adminApi.page<TenantPage>(`/v1/platform/organizations/${orgId}/tenants?${params}`);
  }, [orgId, hostelId, page, query, section]);
  const total = list.data?.meta.total ?? 0;

  return (
    <div className="space-y-3">
      <div role="group" aria-label="Tenant payment status" className="flex gap-1 rounded-xl bg-slate-100 p-1 sm:w-fit">
        {(['active', 'deactive'] as const).map((key) => (
          <button key={key} type="button" aria-pressed={section === key}
            onClick={() => { setSection(key); setPage(1); }}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold capitalize text-slate-600 aria-pressed:bg-[#1F2266] aria-pressed:text-white">
            {key}
            {list.data && <span className="text-xs tabular-nums">{list.data.counts[key]}</span>}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
      <input
        type="search"
        aria-label="Search tenants"
        maxLength={80}
        placeholder="Search name, phone or member ID"
        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm sm:max-w-sm"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setPage(1);
        }}
      />
      <button type="button" disabled={busy} onClick={download} title="Export all enrolled tenants to Excel"
        className="flex items-center gap-2 rounded-lg bg-[#FCD34D] px-4 py-2 text-sm font-semibold text-[#16194A] hover:bg-amber-300 disabled:opacity-60">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none">
          <path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5" />
        </svg>
        {busy ? 'Preparing Excel...' : 'Download Excel'}
      </button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {list.loading ? (
        <p className="text-sm text-slate-500">Loading tenants…</p>
      ) : list.error ? (
        <p role="alert" className="text-sm text-red-600">
          {list.error.message}
        </p>
      ) : !total ? (
        <p className="text-sm text-slate-500">No tenants found.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F5F6FB] text-xs text-slate-600">
              <tr>
                {columns.map((label) => <th key={label} className="px-3 py-3 font-semibold">{label}</th>)}
                <th className="px-3 py-3">Profile</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.data?.data.map((t) => (
                <tr key={t.id} className="hover:bg-indigo-50">
                  {values(t).map((value, i) => (
                    <td key={columns[i]} className="px-3 py-3 first:font-semibold last:whitespace-nowrap">
                      {value || '\u2014'}
                      {i === 0 && t.memberCode && <span className="block text-xs font-normal text-slate-500">{t.memberCode}</span>}
                    </td>
                  ))}
                  <td className="px-3 py-3">
                    <Link href={ADMIN_PATH + '/' + orgId + '/tenants/' + t.id} aria-label={'View ' + t.name}
                      className="font-semibold whitespace-nowrap text-[#1F2266] hover:underline">View &rarr;</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {total > limit && (
        <div className="flex items-center justify-between text-xs text-slate-600">
          <button className="rounded border border-slate-300 px-2 py-1 disabled:opacity-40" disabled={page === 1 || list.loading} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          Page {page} of {Math.ceil(total / limit)} · {total} tenants
          <button
            className="rounded border border-slate-300 px-2 py-1 disabled:opacity-40"
            disabled={page * limit >= total || list.loading}
            onClick={() => setPage(page + 1)}>
            Next
          </button>
        </div>
      )}
    </div>
  );
}
