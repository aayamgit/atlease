import { NextResponse, type NextRequest } from 'next/server';
import { API_URL, clientIpOf, isCrossSite } from '@/lib/bff';

const MAX_BYTES = 5 * 1024 * 1024;
const PATHS: Record<string, (token: string) => string> = {
  pay: (t) => `/v1/public/pay/${t}/upi/screenshot`,
  invite: (t) => `/v1/public/invites/${t}/payment/upi/screenshot`,
};
const fail = (status: number, code: string, message: string) => NextResponse.json({ error: { code, message } }, { status });

/** A tenant's payment screenshot: passes the photo's bytes on unchanged. The link's token is the key. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ kind: string; token: string }> }) {
  const { kind, token } = await params;
  const path = Object.hasOwn(PATHS, kind) ? PATHS[kind] : undefined;
  if (!path) return fail(404, 'NOT_FOUND', 'Page not found');
  if (isCrossSite(request)) return fail(403, 'FORBIDDEN', 'Cross-site request refused');
  const contentType = request.headers.get('content-type')?.split(';')[0]?.trim() ?? '';
  const body = Buffer.from(await request.arrayBuffer());
  if (!/^image\/(jpeg|png|webp)$/.test(contentType) || body.length === 0 || body.length > MAX_BYTES) {
    return fail(400, 'INVALID_FILE', 'Choose a screenshot (JPEG, PNG or WebP) of up to 5 MB');
  }
  const headers: Record<string, string> = { 'Content-Type': contentType, Accept: 'application/json' };
  const secret = process.env.BFF_SHARED_SECRET;
  const clientIp = clientIpOf(request);
  if (secret && clientIp) {
    headers['x-atlease-bff-secret'] = secret;
    headers['x-atlease-client-ip'] = clientIp;
  }
  try {
    const res = await fetch(`${API_URL}${path(encodeURIComponent(token))}`, { method: 'POST', headers, body, cache: 'no-store' });
    return NextResponse.json(await res.json().catch(() => null), { status: res.status });
  } catch {
    return fail(502, 'API_UNREACHABLE', 'The atLease server cannot be reached right now.');
  }
}
