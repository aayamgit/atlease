'use client';

import { useCallback, useEffect, useState } from 'react';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/**
 * Makes an API client that calls the Atlease API through one of this site's proxies. A 401 outside
 * login sends the visitor to `loginPath`.
 */
export function makeApi(apiBase: string, loginPath: string) {
  async function request<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    const res = await fetch(`${apiBase}${path}`, {
      method: init.method ?? 'GET',
      headers: init.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
    });
    if (res.status === 204) return undefined as T;
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      if (res.status === 401 && !path.startsWith('/auth') && !path.startsWith('/v1/auth/otp')) window.location.assign(loginPath);
      throw new ApiError(res.status, json?.error?.code ?? 'HTTP_ERROR', json?.error?.message ?? `Request failed (${res.status})`);
    }
    return json as T;
  }

  return {
    get: <T,>(path: string) => request<{ data: T }>(path).then((r) => r.data),
    post: <T,>(path: string, body: unknown = {}) => request<{ data: T }>(path, { method: 'POST', body }).then((r) => r?.data as T),
    patch: <T,>(path: string, body: unknown) => request<{ data: T }>(path, { method: 'PATCH', body }).then((r) => r.data),
    put: <T,>(path: string, body: unknown) => request<{ data: T }>(path, { method: 'PUT', body }).then((r) => r.data),
    delete: (path: string) => request<void>(path, { method: 'DELETE' }),
    /** For list endpoints that also return `meta`. */
    page: <T,>(path: string) => request<T>(path),
  };
}

/** The owner website's client: /api/... with the owner session. */
export const api = makeApi('/api', '/login');

const sameDeps = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));

/** Loads `load()` on mount and whenever `deps` change. */
export function useApi<T>(load: () => Promise<T>, deps: readonly unknown[]) {
  const [state, setState] = useState<{ data?: T; error: Error | null; loading: boolean }>({ error: null, loading: true });
  const [version, setVersion] = useState(0);
  const key = [...deps, version];

  // Mark as loading in the same render that the inputs change, not afterwards in the effect.
  const [loadedKey, setLoadedKey] = useState(key);
  if (!sameDeps(loadedKey, key)) {
    setLoadedKey(key);
    setState((s) => ({ ...s, loading: true }));
  }

  useEffect(() => {
    let cancelled = false;
    load()
      .then((data) => !cancelled && setState({ data, error: null, loading: false }))
      .catch((error: Error) => !cancelled && setState((s) => ({ ...s, error, loading: false })));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, key);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { ...state, reload };
}
