'use client';

import {
  addDaysISO,
  formatPhone,
  gatewayConfigSchema,
  type GatewayConfigDTO,
  type GatewayEnvironment,
  todayISO,
  type OrgStatus,
  type PaginatedResponse,
  type PlatformOrgDetailDTO,
  type PlatformOrgListItemDTO,
  type PlatformStatsDTO,
} from '@atlease/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { LogoutButton } from '@/components/logout-button';
import { adminApi as api } from '@/lib/admin-client';
import { ADMIN_API, ADMIN_LOGIN_PATH } from '@/lib/admin-path';
import { ApiError, useApi } from '@/lib/client';

const STATUS_STYLE: Record<OrgStatus, string> = {
  trial: 'bg-amber-100 text-amber-800',
  active: 'bg-emerald-100 text-emerald-800',
  suspended: 'bg-red-100 text-red-800',
  cancelled: 'bg-slate-200 text-slate-700',
};
const PAGE_SIZE = 25;
const shortDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

function StatusBadge({ status }: { status: OrgStatus }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[status]}`}>{status}</span>;
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-bold">{value}</p>
    </div>
  );
}

const fieldClass = 'rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal text-slate-900 outline-none focus:border-indigo-600';

/**
 * This business's Cashfree keys. Owners cannot add them in the app: the super admin adds them here
 * after the owner's Cashfree account is ready. Until then tenants can only pay in cash.
 */
function OnlinePayments({ orgId }: { orgId: string }) {
  const gateway = useApi(() => api.get<GatewayConfigDTO>(`/v1/platform/organizations/${orgId}/payment-gateway`), [orgId]);
  const [editing, setEditing] = useState(false);
  const [environment, setEnvironment] = useState<GatewayEnvironment>('production');
  const [appId, setAppId] = useState('');
  const [secretKey, setSecretKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const config = gateway.data;
  const showForm = editing || (config !== undefined && !config.configured);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = gatewayConfigSchema.safeParse({ environment, appId, secretKey });
    if (!parsed.success) {
      setError('Enter the App ID and the Secret Key from the Cashfree dashboard.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.put(`/v1/platform/organizations/${orgId}/payment-gateway`, parsed.data);
      setSecretKey('');
      setAppId('');
      setEditing(false);
      gateway.reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the keys');
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async () => {
    if (!window.confirm('Turn off online payments for this business? Tenants will only be able to pay in cash.')) return;
    setBusy(true);
    setError(null);
    try {
      await api.delete(`/v1/platform/organizations/${orgId}/payment-gateway`);
      gateway.reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not turn off online payments');
    } finally {
      setBusy(false);
    }
  };

  const button = 'rounded-lg border px-3 py-1.5 text-sm font-medium disabled:opacity-50';

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">Online payments (Cashfree)</h3>
        {config?.configured ? (
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
              config.environment === 'production' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
            }`}>
            {config.environment === 'production' ? 'Live' : 'Test mode'}
          </span>
        ) : config ? (
          <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-700">Off: cash only</span>
        ) : null}
      </div>
      {gateway.error ? <p className="text-sm text-red-600">{gateway.error.message}</p> : null}

      {config?.configured && !editing ? (
        <>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
            <dt className="text-slate-500">App ID</dt>
            <dd className="break-all">{config.appId}</dd>
            <dt className="text-slate-500">Secret key</dt>
            <dd>••••{config.secretLast4}</dd>
            <dt className="text-slate-500">Updated</dt>
            <dd>{shortDate(config.updatedAt)}</dd>
            <dt className="text-slate-500">Webhook URL</dt>
            <dd className="break-all">{config.webhookUrl ?? 'Needs the API on https (PUBLIC_API_URL)'}</dd>
          </dl>
          <div className="flex flex-wrap gap-2">
            <button className={`${button} border-slate-300 hover:bg-slate-50`} disabled={busy} onClick={() => setEditing(true)}>
              Change keys
            </button>
            <button className={`${button} border-red-300 text-red-700 hover:bg-red-50`} disabled={busy} onClick={() => void turnOff()}>
              Turn off online payments
            </button>
          </div>
        </>
      ) : null}

      {showForm ? (
        <form onSubmit={save} className="grid gap-3 md:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-600">
            Mode
            <select className={fieldClass} value={environment} onChange={(e) => setEnvironment(e.target.value as GatewayEnvironment)}>
              <option value="production">Live (Production)</option>
              <option value="sandbox">Test (Sandbox)</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-600">
            App ID (Client ID)
            <input className={fieldClass} value={appId} onChange={(e) => setAppId(e.target.value)} autoComplete="off" spellCheck={false} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-600 md:col-span-2">
            Secret Key
            <input
              className={fieldClass}
              type="password"
              value={secretKey}
              onChange={(e) => setSecretKey(e.target.value)}
              autoComplete="new-password"
              spellCheck={false}
            />
          </label>
          <p className="text-xs text-slate-500 md:col-span-2">
            Cashfree checks the keys before they are saved. The secret is stored encrypted and never shown again.
          </p>
          <div className="flex flex-wrap gap-2 md:col-span-2">
            <button className={`${button} border-indigo-700 bg-indigo-700 text-white hover:bg-indigo-800`} disabled={busy}>
              {busy ? 'Checking…' : 'Check and save'}
            </button>
            {config?.configured ? (
              <button type="button" className={`${button} border-slate-300 hover:bg-slate-50`} disabled={busy} onClick={() => setEditing(false)}>
                Cancel
              </button>
            ) : null}
          </div>
        </form>
      ) : null}
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
    </section>
  );
}

function OrgDetail({ orgId, onChanged }: { orgId: string; onChanged: () => void }) {
  const detail = useApi(() => api.get<PlatformOrgDetailDTO>(`/v1/platform/organizations/${orgId}`), [orgId]);
  const [notes, setNotes] = useState('');
  const [loadedNotes, setLoadedNotes] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Show the saved notes whenever they load or change on the server.
  const savedNotes = detail.data ? (detail.data.notes ?? '') : null;
  if (savedNotes !== null && savedNotes !== loadedNotes) {
    setLoadedNotes(savedNotes);
    setNotes(savedNotes);
  }

  const update = async (body: Record<string, unknown>, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/v1/platform/organizations/${orgId}`, body);
      detail.reload();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Update failed');
    } finally {
      setBusy(false);
    }
  };

  const org = detail.data;
  if (detail.error) return <p className="text-red-600">{detail.error.message}</p>;
  if (!org) return <p className="text-slate-500">Loading…</p>;

  const trialBase = org.trialEndsAt && org.trialEndsAt.slice(0, 10) > todayISO() ? org.trialEndsAt.slice(0, 10) : todayISO();
  const button = 'rounded-lg border px-3 py-1.5 text-sm font-medium disabled:opacity-50';

  return (
    <div className="flex flex-col gap-5 rounded-2xl border border-slate-200 bg-white p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-bold">{org.name}</h2>
        <StatusBadge status={org.status} />
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm md:grid-cols-4">
        <dt className="text-slate-500">Owner</dt>
        <dd>{org.owner ? `${org.owner.name ?? '—'} · ${formatPhone(org.owner.phone)}` : '—'}</dd>
        <dt className="text-slate-500">Plan</dt>
        <dd>{org.plan}</dd>
        <dt className="text-slate-500">Trial ends</dt>
        <dd>{shortDate(org.trialEndsAt)}</dd>
        <dt className="text-slate-500">Joined</dt>
        <dd>{shortDate(org.createdAt)}</dd>
        <dt className="text-slate-500">City</dt>
        <dd>{org.city ?? '—'}</dd>
        <dt className="text-slate-500">Staff</dt>
        <dd>{org.staffCount}</dd>
        <dt className="text-slate-500">Active students</dt>
        <dd>{org.activeStudents}</dd>
        <dt className="text-slate-500">Email</dt>
        <dd>{org.email ?? '—'}</dd>
      </dl>

      <div className="flex flex-wrap gap-2">
        {org.status === 'suspended' ? (
          <button className={`${button} border-emerald-300 text-emerald-800 hover:bg-emerald-50`} disabled={busy} onClick={() => void update({ status: 'active' })}>
            Reactivate
          </button>
        ) : (
          <button
            className={`${button} border-red-300 text-red-700 hover:bg-red-50`}
            disabled={busy}
            onClick={() => void update({ status: 'suspended' }, `Suspend ${org.name}? Owner, staff and students lose access until reactivated.`)}>
            Suspend
          </button>
        )}
        {org.status === 'trial' && (
          <>
            <button className={`${button} border-slate-300 hover:bg-slate-50`} disabled={busy} onClick={() => void update({ trialEndsAt: addDaysISO(trialBase, 14) })}>
              Extend trial 14 days
            </button>
            <button className={`${button} border-slate-300 hover:bg-slate-50`} disabled={busy} onClick={() => void update({ status: 'active', plan: 'standard' })}>
              Mark as paid (active)
            </button>
          </>
        )}
      </div>

      <label className="flex flex-col gap-1 text-sm font-medium text-slate-600">
        Internal notes
        <textarea className="min-h-20 rounded-lg border border-slate-300 p-2 font-normal text-slate-900" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <div>
        <button className={`${button} border-slate-300 hover:bg-slate-50`} disabled={busy || notes === (org.notes ?? '')} onClick={() => void update({ notes })}>
          Save notes
        </button>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}

      <OnlinePayments orgId={orgId} />

      <table className="w-full text-left text-sm">
        <thead className="border-b border-slate-200 text-slate-500">
          <tr>
            <th className="py-2 font-medium">Hostel</th>
            <th className="py-2 font-medium">City</th>
            <th className="py-2 font-medium">Type</th>
            <th className="py-2 font-medium">Beds</th>
            <th className="py-2 font-medium">Occupied</th>
          </tr>
        </thead>
        <tbody>
          {org.hostels.map((h) => (
            <tr key={h.id} className="border-b border-slate-100 last:border-0">
              <td className="py-2">
                {h.name} <span className="text-slate-400">{h.code}</span>
              </td>
              <td className="py-2">{h.city}</td>
              <td className="py-2">{h.category}</td>
              <td className="py-2">{h.beds}</td>
              <td className="py-2">{h.occupied}</td>
            </tr>
          ))}
          {org.hostels.length === 0 && (
            <tr>
              <td colSpan={5} className="py-4 text-slate-500">
                No hostels yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export default function OrganizationsPage() {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<OrgStatus | ''>('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);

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
    <div className="flex flex-1 flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center px-6 py-3">
          <span className="text-lg font-bold text-indigo-700">atLease Admin</span>
          <div className="ml-auto">
            <LogoutButton endpoint={`${ADMIN_API}/auth/logout`} afterLogout={ADMIN_LOGIN_PATH} />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-6 py-8">
        <h1 className="text-3xl font-bold">Hostel businesses</h1>
        {stats.data && (
          <section className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-8">
            <Stat label="Businesses" value={stats.data.organizations.total} />
            <Stat label="On trial" value={stats.data.organizations.trial} />
            <Stat label="Active (paid)" value={stats.data.organizations.active} />
            <Stat label="Suspended" value={stats.data.organizations.suspended} />
            <Stat label="Hostels" value={stats.data.hostels} />
            <Stat label="Beds" value={stats.data.beds} />
            <Stat label="Students living" value={stats.data.activeStudents} />
            <Stat label="Users" value={stats.data.users} />
          </section>
        )}

        <div className="flex flex-wrap gap-3">
          <input
            className="w-72 rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-indigo-600"
            placeholder="Search business or hostel"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="rounded-lg border border-slate-300 bg-white px-3 py-2"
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
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Hostel</th>
                  <th className="px-4 py-3 font-medium">Owner</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Trial ends</th>
                  <th className="px-4 py-3 font-medium">Hostels</th>
                  <th className="px-4 py-3 font-medium">Beds</th>
                  <th className="px-4 py-3 font-medium">Students</th>
                  <th className="px-4 py-3 font-medium">Joined</th>
                </tr>
              </thead>
              <tbody>
                {list.data?.data.map((o) => (
                  <tr
                    key={o.id}
                    onClick={() => setSelected(o.id)}
                    className={`cursor-pointer border-b border-slate-100 last:border-0 hover:bg-slate-50 ${selected === o.id ? 'bg-indigo-50' : ''}`}>
                    <td className="px-4 py-3">
                      <p className="font-medium">{o.hostelNames[0] ?? 'No hostel yet'}</p>
                      <p className="text-xs text-slate-500">
                        {o.name}
                        {o.hostelNames.length > 1 ? ` · +${o.hostelNames.length - 1} more` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3">{o.owner ? `${o.owner.name ?? '—'} · ${formatPhone(o.owner.phone)}` : '—'}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={o.status} />
                    </td>
                    <td className="px-4 py-3">{o.status === 'trial' ? shortDate(o.trialEndsAt) : '—'}</td>
                    <td className="px-4 py-3">{o.hostelCount}</td>
                    <td className="px-4 py-3">{o.bedCount}</td>
                    <td className="px-4 py-3">{o.activeStudents}</td>
                    <td className="px-4 py-3">{shortDate(o.createdAt)}</td>
                  </tr>
                ))}
                {list.data && list.data.data.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                      No businesses found.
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
          Page {page} of {pages} · {total} businesses
          <button className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-40" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
            Next
          </button>
        </div>

        {selected && <OrgDetail key={selected} orgId={selected} onChanged={refresh} />}
      </main>
    </div>
  );
}
