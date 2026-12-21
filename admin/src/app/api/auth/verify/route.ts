import type { NextRequest } from 'next/server';
import { callApi, clientIpOf, isCrossSite, isObject, setTokenCookies, toResponse, withoutTokens } from '@/lib/bff';

/** Verifies the OTP with the API and keeps the session tokens in httpOnly cookies. */
export async function POST(request: NextRequest) {
  if (isCrossSite(request)) return toResponse(403, { error: { code: 'FORBIDDEN', message: 'Cross-site request refused' } });
  const input: unknown = await request.json().catch(() => null);
  const { phone, code } = isObject(input) ? input : {};
  const result = await callApi('/v1/auth/otp/verify', {
    method: 'POST',
    body: JSON.stringify({ phone, code, device: { platform: 'web', name: 'Super admin panel' } }),
    userAgent: request.headers.get('user-agent'),
    clientIp: clientIpOf(request),
  });
  const data = result.json?.data;
  if (result.status !== 200 || !isObject(data)) return toResponse(result.status, result.json);

  const response = toResponse(200, { data: withoutTokens(data) });
  setTokenCookies(response, data);
  return response;
}
