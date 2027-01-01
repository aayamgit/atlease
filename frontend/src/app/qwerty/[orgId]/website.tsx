'use client';

import { siteSlugSchema, type OrgSiteDTO } from '@atlease/shared';
import { useState } from 'react';
import { adminApi as api } from '@/lib/admin-client';
import { ApiError, useApi } from '@/lib/client';

const button = 'rounded-lg border px-3 py-1.5 text-sm font-medium disabled:opacity-50';

/** The business's own website: its address, what to do in Cashfree, and moving payments to it. */
export function Website({ orgId }: { orgId: string }) {
  const path = `/v1/platform/organizations/${orgId}/site`;
  const site = useApi(() => api.get<OrgSiteDTO>(path), [path]);
  const [slug, setSlug] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (site.error) return <p className="text-xs text-red-600">{site.error.message}</p>;
  if (!site.data) return <p className="text-xs text-slate-500">Loading…</p>;
  const data = site.data;

  const save = async (body: { slug?: string; payOnSite?: boolean }) => {
    setBusy(true);
    setError(null);
    try {
      await api.put(path, body);
      setSlug(null);
      site.reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  };

  const saveSlug = () => {
    const parsed = siteSlugSchema.safeParse(slug ?? '');
    if (!parsed.success) setError(parsed.error.issues[0]?.message ?? 'Check the address');
    else if (!data.payOnSite || window.confirm('Payments go back to the main website until Cashfree approves the new address. Change it?')) void save({ slug: parsed.data });
  };

  return (
    <div className="grid gap-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <a href={data.url} target="_blank" rel="noreferrer" className="font-semibold text-indigo-700 underline">
          {data.url}
        </a>
        <a href={`/site/preview/${data.slug}`} target="_blank" rel="noreferrer" className={`${button} border-slate-300 hover:bg-slate-50`}>
          Preview
        </a>
        <button className={`${button} border-slate-300 hover:bg-slate-50`} disabled={busy} onClick={() => setSlug(slug === null ? data.slug : null)}>
          {slug === null ? 'Change address' : 'Cancel'}
        </button>
      </div>
      {slug !== null ? (
        <div className="flex flex-wrap gap-2">
          <input
            aria-label="Website address"
            className="rounded-lg border border-slate-300 px-3 py-1.5"
            value={slug}
            onChange={(e) => setSlug(e.target.value.toLowerCase())}
          />
          <button className={`${button} border-indigo-700 bg-indigo-700 text-white`} disabled={busy || slug === data.slug} onClick={saveSlug}>
            Save address
          </button>
        </div>
      ) : null}
      <p className="text-slate-600">
        Add this website in the owner&apos;s Cashfree dashboard: Developers &gt; Whitelisting &gt; Add New &gt; Website URL. Once Cashfree approves it, turn
        on payments here.
      </p>
      <label className="flex items-center gap-2 font-medium">
        <input type="checkbox" checked={data.payOnSite} disabled={busy} onChange={(e) => void save({ payOnSite: e.target.checked })} />
        Cashfree approved it: tenants pay on this website
      </label>
      {error ? <p className="text-xs text-red-600">{error}</p> : null}
    </div>
  );
}
