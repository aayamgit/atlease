'use client';

import { gatewayConfigSchema, type GatewayConfigDTO, type GatewayEnvironment, type PaymentGatewaysDTO } from '@atlease/shared';
import { useState, type FormEvent } from 'react';
import { adminApi as api } from '@/lib/admin-client';
import { ApiError, useApi } from '@/lib/client';
import { shortDate } from '../display';

const fieldClass = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900 outline-none focus:border-indigo-600';
const button = 'rounded-lg border px-3 py-1.5 text-sm font-medium disabled:opacity-50';

/** The business's Cashfree keys and each hostel's, loaded once for the whole page. */
export function useGateways(orgId: string) {
  return useApi(() => api.get<PaymentGatewaysDTO>(`/v1/platform/organizations/${orgId}/payment-gateways`), [orgId]);
}
type Gateways = ReturnType<typeof useGateways>;

function KeysBadge({ config }: { config: GatewayConfigDTO }) {
  if (!config.configured) return null;
  const live = config.environment === 'production';
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${live ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
      {live ? 'Live' : 'Test mode'}
    </span>
  );
}

function KeysSummary({ config }: { config: GatewayConfigDTO }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
      <dt className="text-slate-500">App ID</dt>
      <dd className="break-all text-slate-700">{config.appId}</dd>
      <dt className="text-slate-500">Secret key</dt>
      <dd className="text-slate-700">••••{config.secretLast4}</dd>
      <dt className="text-slate-500">Updated</dt>
      <dd className="text-slate-700">{shortDate(config.updatedAt)}</dd>
    </dl>
  );
}

function KeysForm({ busy, onSave, onCancel }: { busy: boolean; onSave: (input: unknown) => void; onCancel: () => void }) {
  const [environment, setEnvironment] = useState<GatewayEnvironment>('production');
  const [appId, setAppId] = useState('');
  const [secretKey, setSecretKey] = useState('');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave({ environment, appId, secretKey });
  };

  return (
    <form onSubmit={submit} className="grid gap-3 rounded-lg bg-slate-50 p-3 md:grid-cols-2">
      <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
        Mode
        <select className={fieldClass} value={environment} onChange={(e) => setEnvironment(e.target.value as GatewayEnvironment)}>
          <option value="production">Live (Production)</option>
          <option value="sandbox">Test (Sandbox)</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
        App ID (Client ID)
        <input className={fieldClass} value={appId} onChange={(e) => setAppId(e.target.value)} autoComplete="off" spellCheck={false} />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 md:col-span-2">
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
        <button type="button" className={`${button} border-slate-300 bg-white hover:bg-slate-50`} disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/**
 * Add, change or remove one set of keys. `path` is the business's keys or one hostel's.
 * Owners cannot do this in the app: only the super admin, here.
 */
function KeysEditor({
  path,
  config,
  gateways,
  addLabel,
  removeQuestion,
}: {
  path: string;
  config: GatewayConfigDTO;
  gateways: Gateways;
  addLabel: string;
  removeQuestion: string;
}) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>, fallback: string) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setEditing(false);
      gateways.reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : fallback);
    } finally {
      setBusy(false);
    }
  };

  const save = (input: unknown) => {
    const parsed = gatewayConfigSchema.safeParse(input);
    if (!parsed.success) {
      setError('Enter the App ID and the Secret Key from the Cashfree dashboard.');
      return;
    }
    void run(() => api.put(path, parsed.data), 'Could not save the keys');
  };

  const remove = () => {
    if (!window.confirm(removeQuestion)) return;
    void run(() => api.delete(path), 'Could not remove the keys');
  };

  return (
    <div className="flex flex-col gap-2">
      {config.configured ? <KeysSummary config={config} /> : null}
      {editing ? (
        <KeysForm busy={busy} onSave={save} onCancel={() => setEditing(false)} />
      ) : (
        <div className="flex flex-wrap gap-2">
          <button className={`${button} border-slate-300 bg-white hover:bg-slate-50`} disabled={busy} onClick={() => setEditing(true)}>
            {config.configured ? 'Change keys' : addLabel}
          </button>
          {config.configured ? (
            <button className={`${button} border-red-300 bg-white text-red-700 hover:bg-red-50`} disabled={busy} onClick={remove}>
              Remove
            </button>
          ) : null}
        </div>
      )}
      {error ? <p className="text-xs text-red-600">{error}</p> : null}
    </div>
  );
}

const basePath = (orgId: string) => `/v1/platform/organizations/${orgId}/payment-gateways`;

/** Keys that cover every hostel without its own. Shown with the owner's details. */
export function BusinessKeys({ orgId, gateways }: { orgId: string; gateways: Gateways }) {
  const business = gateways.data?.business;
  if (gateways.error) return <p className="text-xs text-red-600">{gateways.error.message}</p>;
  if (!business) return <p className="text-xs text-slate-500">Loading…</p>;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <span>Used by every hostel that has no keys of its own.</span>
        {business.configured ? <KeysBadge config={business} /> : <span className="font-semibold text-slate-600">Not added</span>}
      </div>
      <KeysEditor
        path={`${basePath(orgId)}/business`}
        config={business}
        gateways={gateways}
        addLabel="Add business keys"
        removeQuestion="Remove the business keys? Hostels without their own keys will take cash only."
      />
    </div>
  );
}

/** One hostel's payments: its own keys, the business's, or cash only. */
export function HostelKeys({ orgId, hostelId, gateways }: { orgId: string; hostelId: string; gateways: Gateways }) {
  const data = gateways.data;
  if (gateways.error) return <p className="text-xs text-red-600">{gateways.error.message}</p>;
  if (!data) return <p className="text-xs text-slate-500">Loading…</p>;
  const hostel = data.hostels.find((h) => h.hostelId === hostelId);
  if (!hostel) return <p className="text-xs text-slate-500">Online payments are set only for active hostels.</p>;

  return (
    <div className="flex flex-col gap-3">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        {hostel.uses === 'own' ? (
          <>
            <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-semibold text-indigo-800">Own Cashfree account</span>
            <KeysBadge config={hostel.own} />
          </>
        ) : hostel.uses === 'business' ? (
          <>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">Uses business keys</span>
            <KeysBadge config={data.business} />
          </>
        ) : (
          <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-700">Off: cash only</span>
        )}
      </p>
      <p className="text-xs text-slate-500">
        Add keys here only if this hostel&apos;s money goes to a different Cashfree account. Business keys are in the owner section above.
      </p>
      <KeysEditor
        path={`${basePath(orgId)}/hostels/${hostelId}`}
        config={hostel.own}
        gateways={gateways}
        addLabel="Add own keys for this hostel"
        removeQuestion={
          data.business.configured
            ? `Remove ${hostel.name}'s own keys? It will use the business keys.`
            : `Remove ${hostel.name}'s own keys? It will take cash only.`
        }
      />
    </div>
  );
}
