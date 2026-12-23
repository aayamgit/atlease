import type { NextRequest } from 'next/server';
import { forwardToApi } from '@/lib/bff';

/** Super admin panel: browser -> this proxy -> Atlease API /v1/..., with the admin session cookie. */
async function handler(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  return forwardToApi(request, `/v1/${path.map(encodeURIComponent).join('/')}${request.nextUrl.search}`, 'admin');
}

export { handler as DELETE, handler as GET, handler as PATCH, handler as POST, handler as PUT };
