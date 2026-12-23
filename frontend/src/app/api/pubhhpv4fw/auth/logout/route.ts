import { NextResponse, type NextRequest } from 'next/server';
import { callApi, clearTokens, isCrossSite, readTokens, toResponse } from '@/lib/bff';

export async function POST(request: NextRequest) {
  if (isCrossSite(request)) return toResponse(403, { error: { code: 'FORBIDDEN', message: 'Cross-site request refused' } });
  const { refreshToken } = await readTokens('admin');
  if (refreshToken) await callApi('/v1/auth/logout', { method: 'POST', body: JSON.stringify({ refreshToken }) });
  const response = new NextResponse(null, { status: 204 });
  clearTokens(response, 'admin');
  return response;
}
