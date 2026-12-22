import type { ApiErrorBody, RefreshResponseDTO } from '@atlease/shared';
import { API_URL } from './config';
import { clearRefreshToken, getRefreshToken, setRefreshToken } from './token-store';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const isNetworkError = (err: unknown) => err instanceof ApiError && err.code === 'NETWORK_ERROR';

/** Field errors from a 400 VALIDATION_ERROR, keyed by path ("student.phone"). */
export function fieldErrors(err: unknown): Record<string, string> {
  if (!(err instanceof ApiError) || !Array.isArray(err.details)) return {};
  const out: Record<string, string> = {};
  for (const d of err.details as Array<{ path?: string; message?: string }>) {
    if (d.path && d.message && !out[d.path]) out[d.path] = d.message;
  }
  return out;
}

let accessToken: string | null = null;
let refreshInFlight: Promise<boolean> | null = null;
let sessionEndedListener: (() => void) | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

/** Called when the session can no longer be refreshed (logged out elsewhere, token expired, account disabled). */
export function onSessionEnded(listener: (() => void) | null): void {
  sessionEndedListener = listener;
}

/** The current access token, for requests the app does not make itself (e.g. loading a photo). */
export function getAccessToken(): string | null {
  return accessToken;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Send a file as the request body instead of JSON. */
  file?: { blob: Blob; contentType: string };
  /** Send the access token. Default true. */
  auth?: boolean;
}

async function send<T>(path: string, { method = 'GET', body, file, auth = true }: RequestOptions): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (file) headers['Content-Type'] = file.contentType;
  else if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth && accessToken) headers.Authorization = `Bearer ${accessToken}`;

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      ...(file ? { body: file.blob } : body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach Atlease. Check your internet connection and try again.');
  }
  if (res.status === 204) return undefined as T;

  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const error = (json as ApiErrorBody | null)?.error;
    throw new ApiError(res.status, error?.code ?? 'HTTP_ERROR', error?.message ?? `Request failed (${res.status})`, error?.details);
  }
  return json as T;
}

/**
 * Gets a new access token with the stored refresh token. Parallel callers share one request.
 * Resolves false when there is no usable session. Network errors are rethrown so a phone
 * that is offline does not get logged out.
 */
export function refreshAccessToken(): Promise<boolean> {
  refreshInFlight ??= (async () => {
    try {
      const refreshToken = await getRefreshToken();
      if (!refreshToken) return false;
      const { data } = await send<{ data: RefreshResponseDTO }>('/v1/auth/refresh', {
        method: 'POST',
        body: { refreshToken },
        auth: false,
      });
      accessToken = data.accessToken;
      if (data.refreshToken) await setRefreshToken(data.refreshToken);
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        accessToken = null;
        await clearRefreshToken();
        return false;
      }
      throw err;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

/** Authenticated request. On 401 it refreshes the access token once and retries. */
async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (options.auth === false) return send<T>(path, options);
  try {
    return await send<T>(path, options);
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 401) throw err;
    if (!(await refreshAccessToken())) {
      sessionEndedListener?.();
      throw err;
    }
    return send<T>(path, options);
  }
}

/** Calls that return `{ data }` and unwrap it. */
export const api = {
  get: <T>(path: string) => request<{ data: T }>(path).then((r) => r.data),
  post: <T>(path: string, body?: unknown, auth = true) =>
    request<{ data: T }>(path, { method: 'POST', body: body ?? {}, auth }).then((r) => r?.data as T),
  put: <T>(path: string, body: unknown) => request<{ data: T }>(path, { method: 'PUT', body }).then((r) => r.data),
  patch: <T>(path: string, body: unknown) => request<{ data: T }>(path, { method: 'PATCH', body }).then((r) => r.data),
  delete: (path: string) => request<void>(path, { method: 'DELETE' }),
  /** For list endpoints that also return `meta`. */
  page: <T>(path: string) => request<T>(path),
  /** POSTs a local file (e.g. a photo's file:// uri) as the raw request body. */
  upload: async <T>(path: string, fileUri: string, contentType: string) => {
    const blob = await (await fetch(fileUri)).blob();
    return request<{ data: T }>(path, { method: 'POST', file: { blob, contentType } }).then((r) => r.data);
  },
};
