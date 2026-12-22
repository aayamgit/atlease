import { NextResponse, type NextRequest } from 'next/server';
import { API_URL, clientIpOf } from '@/lib/bff';

const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Browser -> /api/join/<token>/documents?kind=... -> API /v1/public/invites/<token>/documents.
 * Passes the file's bytes through unchanged. No login: the admission link's token is the key.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const contentType = request.headers.get('content-type')?.split(';')[0]?.trim() ?? '';
  if (!ALLOWED.has(contentType)) {
    return NextResponse.json({ error: { code: 'INVALID_FILE', message: 'Choose a photo (JPEG, PNG, WebP) or a PDF' } }, { status: 400 });
  }
  const body = Buffer.from(await request.arrayBuffer());
  if (body.length === 0 || body.length > MAX_BYTES) {
    return NextResponse.json({ error: { code: 'INVALID_FILE', message: 'The file must be under 5 MB' } }, { status: 400 });
  }

  const headers: Record<string, string> = { 'Content-Type': contentType, Accept: 'application/json' };
  const secret = process.env.BFF_SHARED_SECRET;
  const clientIp = clientIpOf(request);
  if (secret && clientIp) {
    headers['x-atlease-bff-secret'] = secret;
    headers['x-atlease-client-ip'] = clientIp;
  }
  const kind = request.nextUrl.searchParams.get('kind') ?? '';
  try {
    const res = await fetch(`${API_URL}/v1/public/invites/${encodeURIComponent(token)}/documents?kind=${encodeURIComponent(kind)}`, {
      method: 'POST',
      headers,
      body,
      cache: 'no-store',
    });
    const json: unknown = await res.json().catch(() => null);
    return NextResponse.json(json, { status: res.status });
  } catch {
    return NextResponse.json({ error: { code: 'API_UNREACHABLE', message: 'The atLease server cannot be reached right now.' } }, { status: 502 });
  }
}
