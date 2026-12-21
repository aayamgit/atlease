import type { NextRequest } from 'next/server';
import { forwardToApi } from '@/lib/bff';

/** Browser -> /api/v1/... -> Atlease API /v1/..., with the access token from the httpOnly cookie. */
async function handler(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  return forwardToApi(request, `/v1/${path.map(encodeURIComponent).join('/')}${request.nextUrl.search}`);
}

export { handler as DELETE, handler as GET, handler as PATCH, handler as POST };
