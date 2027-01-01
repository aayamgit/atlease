'use client';

import { addDaysISO, formatINR, formatPhone, todayISO, type PlatformOrgDetailDTO } from '@atlease/shared';
import Link from 'next/link';
import { Suspense, use, useState, type ReactNode } from 'react';
import { LogoutButton } from '@/components/logout-button';
import { adminApi as api } from '@/lib/admin-client';
import { ADMIN_API, ADMIN_LOGIN_PATH, ADMIN_PATH } from '@/lib/admin-path';
import { ApiError, useApi } from '@/lib/client';
import { AdminBrand } from '../brand';
import { shortDate, StatusBadge } from '../display';
import { BusinessKeys, HostelKeys, useGateways } from './online-payments';
import { Photo } from './photo';
import { StaffList } from './staff-list';
import { TenantList } from './tenant-list';
import { Transactions } from './transactions';
import { UpiDirect } from './upi-direct';
import { Website } from './website';

type Org = PlatformOrgDetailDTO;
type Hostel = Org['hostels'][number];

const button = 'rounded-lg border px-3 py-1.5 text-sm font-medium disabled:opacity-50';

/** A section that opens and closes, so each part of the page stays out of the way until needed. */
function Fold({ title, meta, defaultOpen = false, children }: { title: string; meta?: ReactNode; defaultOpen?: boolean; children: ReactNode }) {
  return (
    <details open={defaultOpen} className="group rounded-xl border border-slate-200 bg-white">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 select-none [&::-webkit-details-marker]:hidden">
        <span className="text-sm font-semibold text-[#16194A]">{title}</span>
        {meta ? <span className="text-xs text-slate-500">{meta}</span> : null}
        <span aria-hidden className="ml-auto text-slate-400 transition-transform group-open:rotate-180">
          ▾
        </span>
      </summary>
      <div className="border-t border-slate-100 px-4 py-4">{children}</div>
    </details>
  );
}

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-sm text-slate-900">{children}</dd>
    </div>
  );
}

/* --------------------------------- owner ---------------------------------- */

function OwnerCard({ org, reload, gateways }: { org: Org; reload: () => void; gateways: ReturnType<typeof useGateways> }) {
  const [notes, setNotes] = useState('');
  const [loadedNotes, setLoadedNotes] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Show the saved notes whenever they load or change on the server.
  const savedNotes = org.notes ?? '';
  if (savedNotes !== loadedNotes) {
    setLoadedNotes(savedNotes);
    setNotes(savedNotes);
  }

  const update = async (body: Record<string, unknown>, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/v1/platform/organizations/${org.id}`, body);
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Update failed');
    } finally {
      setBusy(false);
    }
  };

  const trialBase = org.trialEndsAt && org.trialEndsAt.slice(0, 10) > todayISO() ? org.trialEndsAt.slice(0, 10) : todayISO();
  const turnover = org.hostels.reduce((sum, h) => sum + (h.status === 'active' ? h.maxMonthlyRentPaise : 0), 0);
  const ownerName = org.owner?.name ?? 'Owner';

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex size-11 items-center justify-center rounded-full bg-[#1F2266] text-lg font-bold text-[#FCD34D]">
          {ownerName.trim().charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0">
          <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">Owner</p>
          <h1 className="text-lg font-bold">{ownerName}</h1>
        </div>
        <div className="ml-auto">
          <StatusBadge status={org.status} />
        </div>
      </div>

      {org.dataDeleteBy && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          The owner deleted this account in the app. Remove its data by <b>{shortDate(org.dataDeleteBy)}</b>. Reactivate brings the business and the owner’s login back.
        </p>
      )}

      <dl className="grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-4">
        <Info label="Mobile">{org.owner ? <a className="underline-offset-4 hover:underline" href={`tel:${org.owner.phone}`}>{formatPhone(org.owner.phone)}</a> : '—'}</Info>
        <Info label="Email">{org.email ?? '—'}</Info>
        <Info label="Plan">
          <span className="capitalize">{org.plan}</span>
        </Info>
        <Info label={org.status === 'trial' ? 'Trial ends' : 'Joined'}>{shortDate(org.status === 'trial' ? org.trialEndsAt : org.createdAt)}</Info>
        <Info label="Hostels">{org.hostels.length}</Info>
        <Info label="Staff">{org.staffCount}</Info>
        <Info label="Tenants living">{org.activeStudents}</Info>
        <Info label="Max monthly turnover">{formatINR(turnover)}</Info>
      </dl>

      <div className="flex flex-wrap gap-2">
        {org.status === 'suspended' || org.status === 'cancelled' ? (
          <button className={`${button} border-emerald-300 text-emerald-800 hover:bg-emerald-50`} disabled={busy} onClick={() => void update({ status: 'active' })}>
            Reactivate
          </button>
        ) : (
          <button
            className={`${button} border-red-300 text-red-700 hover:bg-red-50`}
            disabled={busy}
            onClick={() => void update({ status: 'suspended' }, `Suspend ${ownerName}'s account? Owner, staff and tenants lose access until reactivated.`)}>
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
      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="space-y-2">
        <Fold title="Online payments: business keys" meta={gateways.data?.business.configured ? 'Added' : 'Not added'}>
          <BusinessKeys orgId={org.id} gateways={gateways} />
        </Fold>
        <Fold title="Website">
          <Website orgId={org.id} />
        </Fold>
        <Fold title="Internal notes" meta={org.notes ? 'Has notes' : undefined}>
          <textarea
            aria-label="Internal notes"
            className="min-h-20 w-full rounded-lg border border-slate-300 p-2 text-sm"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <button className={`${button} mt-2 border-slate-300 hover:bg-slate-50`} disabled={busy || notes === savedNotes} onClick={() => void update({ notes })}>
            Save notes
          </button>
        </Fold>
      </div>
    </section>
  );
}

/* --------------------------------- hostels -------------------------------- */

function HostelDetails({ org, hostel }: { org: Org; hostel: Hostel }) {
  return (
    <dl className="grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-4">
      <div className="col-span-2 sm:col-span-4">
        <Info label="Address">{hostel.address || 'Not provided'}</Info>
      </div>
      <Info label="Contact">
        {hostel.contacts.length
          ? hostel.contacts.map((phone) => (
              <a key={phone} className="block underline-offset-4 hover:underline" href={`tel:${phone}`}>
                {formatPhone(phone)}
              </a>
            ))
          : '—'}
      </Info>
      <Info label="Type">
        <span className="capitalize">{hostel.category}</span>
      </Info>
      <Info label="Code">{hostel.code}</Info>
      <Info label="Added">{shortDate(hostel.createdAt)}</Info>
      <Info label="Rooms">{hostel.rooms}</Info>
      <Info label="Beds">{hostel.beds}</Info>
      <Info label="Occupied">{hostel.occupied}</Info>
      <Info label="Vacant">{Math.max(0, hostel.beds - hostel.occupied)}</Info>
      <Info label="Plan">
        <span className="capitalize">{org.plan}</span>
      </Info>
      <Info label="Status">
        <span className="capitalize">{hostel.status}</span>
      </Info>
      <div className="col-span-2">
        <Info label="Max monthly turnover">
          {formatINR(hostel.maxMonthlyRentPaise)}
        </Info>
      </div>
    </dl>
  );
}

function HostelPhotos({ org, hostel }: { org: Org; hostel: Hostel }) {
  if (!hostel.photos.length) return <p className="text-sm text-slate-500">No photos uploaded for this hostel.</p>;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {hostel.photos.map((photo, i) => (
        <figure key={photo.id}>
          <Photo
            src={`${ADMIN_API}/v1/platform/organizations/${org.id}/hostels/${hostel.id}/photos/${photo.id}`}
            alt={`${hostel.name} ${photo.category} ${i + 1}`}
          />
          <figcaption className="mt-1 text-xs text-slate-600 capitalize">{photo.category.replaceAll('_', ' ')}</figcaption>
        </figure>
      ))}
    </div>
  );
}

function HostelTabs({ org, gateways }: { org: Org; gateways: ReturnType<typeof useGateways> }) {
  // First-added hostel first.
  const hostels = [...org.hostels].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const hostel = hostels.find((h) => h.id === selectedId) ?? hostels[0];

  if (!hostel) return <p className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-500">No hostel added yet.</p>;

  const keysState = gateways.data?.hostels.find((h) => h.hostelId === hostel.id)?.uses;
  const keysMeta = keysState === 'own' ? 'Own account' : keysState === 'business' ? 'Business keys' : keysState === 'none' ? 'Cash only' : undefined;

  return (
    <section className="space-y-3">
      <div role="tablist" aria-label="Hostels" className="flex gap-2 overflow-x-auto pb-1">
        {hostels.map((h) => {
          const active = h.id === hostel.id;
          return (
            <button
              key={h.id}
              role="tab"
              aria-selected={active}
              onClick={() => setSelectedId(h.id)}
              className={`shrink-0 rounded-full border px-4 py-2 text-sm font-semibold whitespace-nowrap ${
                active ? 'border-[#1F2266] bg-[#1F2266] text-white' : 'border-slate-300 bg-white text-[#1F2266] hover:bg-indigo-50'
              }`}>
              {h.name}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" key={hostel.id} className="space-y-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-1">
          <h2 className="text-lg font-bold">{hostel.name}</h2>
          <span className="text-xs text-slate-500">
            {hostel.code} · <span className="capitalize">{hostel.category}</span> · {hostel.city || '—'}
          </span>
        </div>
        <Fold title="Hostel details" meta={`${hostel.rooms} rooms · ${hostel.beds} beds · ${hostel.occupied} occupied`} defaultOpen>
          <HostelDetails org={org} hostel={hostel} />
        </Fold>
        <Fold title="Online payments (Cashfree)" meta={keysMeta}>
          <HostelKeys orgId={org.id} hostelId={hostel.id} gateways={gateways} />
        </Fold>
        <Fold title="Direct UPI (owner approves)">
          <UpiDirect orgId={org.id} hostelId={hostel.id} />
        </Fold>
        <Fold title="Photos" meta={`${hostel.photos.length}`}>
          <HostelPhotos org={org} hostel={hostel} />
        </Fold>
        <Fold title="Tenants" meta={`${hostel.occupied} living`}>
          <TenantList orgId={org.id} hostel={hostel} />
        </Fold>
        <Fold title="Staff">
          <StaffList orgId={org.id} hostelId={hostel.id} />
        </Fold>
        <Fold title="Transactions" meta="Month wise">
          <Transactions orgId={org.id} hostelId={hostel.id} />
        </Fold>
      </div>
    </section>
  );
}

function OrgDetail({ orgId }: { orgId: string }) {
  const detail = useApi(() => api.get<PlatformOrgDetailDTO>(`/v1/platform/organizations/${orgId}`), [orgId]);
  const gateways = useGateways(orgId);
  const org = detail.data;
  if (detail.error) return <p className="text-red-600">{detail.error.message}</p>;
  if (!org) return <p className="text-slate-500">Loading…</p>;
  return (
    <div className="space-y-5 wrap-anywhere">
      <OwnerCard org={org} reload={detail.reload} gateways={gateways} />
      <HostelTabs org={org} gateways={gateways} />
    </div>
  );
}

function BusinessPageContent({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = use(params);
  return (
    <div className="flex-1 bg-[#F5F6FB] text-[#16194A] [&_button:enabled]:cursor-pointer">
      <header className="bg-[#1F2266] text-white [&_button]:border-white/30 [&_button:hover]:bg-white/10">
        <div className="mx-auto flex max-w-7xl items-center px-4 py-4 sm:px-6">
          <AdminBrand />
          <div className="ml-auto">
            <LogoutButton endpoint={`${ADMIN_API}/auth/logout`} afterLogout={ADMIN_LOGIN_PATH} />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-4 px-4 py-6">
        <Link href={ADMIN_PATH} className="inline-block text-sm font-semibold hover:underline">
          &larr; All businesses
        </Link>
        <OrgDetail key={orgId} orgId={orgId} />
      </main>
    </div>
  );
}

/** Reading the URL's ids waits for the request, so it sits inside a Suspense boundary. */
export default function BusinessPage(props: { params: Promise<{ orgId: string }> }) {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-slate-500">Loading…</p>}>
      <BusinessPageContent {...props} />
    </Suspense>
  );
}
