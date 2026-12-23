'use client';

import { useState } from 'react';

/** Logs out of the owner website by default; the admin panel passes its own endpoint and page. */
export function LogoutButton({ endpoint = '/api/auth/logout', afterLogout = '/login' }: { endpoint?: string; afterLogout?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-100 disabled:opacity-50"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await fetch(endpoint, { method: 'POST' });
        window.location.assign(afterLogout);
      }}>
      Log out
    </button>
  );
}
