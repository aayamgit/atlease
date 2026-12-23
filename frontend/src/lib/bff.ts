/**
 * Server-side "backend for frontend". The browser talks only to this Next.js app; tokens live in
 * httpOnly cookies here and are attached to calls to the Atlease API. Browser code never sees them.
 */
import { cookies } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';

export const API_URL = (process.env.ATLEASE_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');

/**
 * Two separate sessions live on this site: the owner website ('web') and the super admin panel
 * ('admin'). Each has its own cookies, so logging in or out of one never touches the other.
 */
export type SessionKind = 'web' | 'admin';
const cookieNames = (kind: SessionKind) => ({ access: `atl_${kind}_at`, refresh: `atl_${kind}_rt` });
const REFRESH_MAX_AGE = 30 * 24 * 3600;

export type Json = Record<string, unknown>;
export const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

const cookieOptions = (maxAge: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/',
  maxAge,
});

/** The visitor's IP as seen by this server (Vercel sets x-forwarded-for). */
export function clientIpOf(request: NextRequest): string | null {
  return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip');
}

export async function callApi(
  path: string,
  init: {
    method: string;
    body?: string | undefined;
    accessToken?: string | undefined;
    userAgent?: string | null;
    clientIp?: string | null;
  },
): Promise<{ status: number; json: Json | null; image?: Response }> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (init.body) headers['Content-Type'] = 'application/json';
  if (init.accessToken) headers.Authorization = `Bearer ${init.accessToken}`;
  if (init.userAgent) headers['User-Agent'] = init.userAgent;
  // Lets the API rate-limit per visitor rather than per web server. Needs the same secret on the API.
  const secret = process.env.BFF_SHARED_SECRET;
  if (secret && init.clientIp) {
    headers['x-atlease-bff-secret'] = secret;
    headers['x-atlease-client-ip'] = init.clientIp;
  }
  try {
    const res = await fetch(`${API_URL}${path}`, { method: init.method, headers, body: init.body, cache: 'no-store' });
    if (res.ok && /^image\/(jpeg|png|webp|avif|gif)$/i.test(res.headers.get('content-type') ?? '')) {
      return { status: res.status, json: null, image: res };
    }
    const json = res.status === 204 ? null : await res.json().catch(() => null);
    return { status: res.status, json: isObject(json) ? json : null };
  } catch {
    return { status: 502, json: { error: { code: 'API_UNREACHABLE', message: 'The Atlease server cannot be reached right now.' } } };
  }
}

/** Stores any tokens found in an API payload as httpOnly cookies. */
export function setTokenCookies(response: NextResponse, data: Json, kind: SessionKind = 'web'): void {
  const names = cookieNames(kind);
  if (typeof data.accessToken === 'string') {
    const maxAge = typeof data.expiresIn === 'number' ? data.expiresIn : 900;
    response.cookies.set(names.access, data.accessToken, cookieOptions(maxAge));
  }
  if (typeof data.refreshToken === 'string') {
    response.cookies.set(names.refresh, data.refreshToken, cookieOptions(REFRESH_MAX_AGE));
  }
}

/** The payload without tokens, safe to send to the browser. */
export function withoutTokens(data: Json): Json {
  const copy = { ...data };
  delete copy.accessToken;
  delete copy.refreshToken;
  delete copy.expiresIn;
  return copy;
}

const carriesTokens = (data: unknown): data is Json =>
  isObject(data) && ('accessToken' in data || 'refreshToken' in data);

export function clearTokens(response: NextResponse, kind: SessionKind = 'web'): void {
  const names = cookieNames(kind);
  response.cookies.delete(names.access);
  response.cookies.delete(names.refresh);
}

export async function readTokens(kind: SessionKind = 'web'): Promise<{ accessToken?: string; refreshToken?: string }> {
  const names = cookieNames(kind);
  const store = await cookies();
  return { accessToken: store.get(names.access)?.value, refreshToken: store.get(names.refresh)?.value };
}

export function toResponse(status: number, json: Json | null): NextResponse {
  return json === null ? new NextResponse(null, { status }) : NextResponse.json(json, { status });
}

/**
 * State-changing requests must come from this site's own pages: the browser's Origin must name the
 * host the request was sent to. Compared with the Host header, not nextUrl, because a dev server
 * bound to 0.0.0.0 (or a proxy) sees a different address than the one in the browser.
 */
export function isCrossSite(request: NextRequest): boolean {
  if (request.method === 'GET' || request.method === 'HEAD') return false;
  const origin = request.headers.get('origin');
  if (origin === null) return false;
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  try {
    return host === null || new URL(origin).host !== host;
  } catch {
    return true;
  }
}

async function refresh(refreshToken: string, clientIp: string | null): Promise<Json | null> {
  const result = await callApi('/v1/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken }), clientIp });
  return result.status === 200 && isObject(result.json?.data) ? result.json.data : null;
}

/**
 * Forwards a browser request to the API with the access token from the cookie. When the access
 * token is missing or expired it refreshes once and retries. Tokens in responses (login, switching
 * role, onboarding) are moved into cookies.
 */
export async function forwardToApi(request: NextRequest, apiPath: string, kind: SessionKind = 'web'): Promise<NextResponse> {
  if (isCrossSite(request)) return toResponse(403, { error: { code: 'FORBIDDEN', message: 'Cross-site request refused' } });

  const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : (await request.text()) || undefined;
  const { accessToken, refreshToken } = await readTokens(kind);
  const clientIp = clientIpOf(request);
  let token = accessToken;
  let refreshed: Json | null = null;

  if (!token && refreshToken) {
    refreshed = await refresh(refreshToken, clientIp);
    token = typeof refreshed?.accessToken === 'string' ? refreshed.accessToken : undefined;
  }
  const send = () =>
    callApi(apiPath, { method: request.method, body, accessToken: token, userAgent: request.headers.get('user-agent'), clientIp });
  let result = await send();
  if (result.status === 401 && refreshToken && !refreshed) {
    refreshed = await refresh(refreshToken, clientIp);
    if (typeof refreshed?.accessToken === 'string') {
      token = refreshed.accessToken;
      result = await send();
    }
  }

  const data = result.json?.data;
  const tokenData = carriesTokens(data) ? data : null;
  const payload = result.json && tokenData ? { ...result.json, data: withoutTokens(tokenData) } : result.json;

  const response = result.image
    ? new NextResponse(result.image.body, {
        headers: {
          'Content-Type': result.image.headers.get('content-type')!,
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      })
    : toResponse(result.status, payload);
  if (refreshed) setTokenCookies(response, refreshed, kind);
  if (tokenData) setTokenCookies(response, tokenData, kind);
  if (result.status === 401) clearTokens(response, kind);
  return response;
}
