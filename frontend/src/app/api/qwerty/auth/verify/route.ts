import type { NextRequest } from 'next/server';
import { callApi, clientIpOf, isCrossSite, isObject, setTokenCookies, toResponse, withoutTokens } from '@/lib/bff';

/**
 * Verifies the OTP with the API. Only a super admin gets a session here: anyone else is logged
 * straight out again and gets no cookie.
 */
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

  if (data.isSuperAdmin !== true) {
    if (typeof data.refreshToken === 'string') {
      await callApi('/v1/auth/logout', { method: 'POST', body: JSON.stringify({ refreshToken: data.refreshToken }) });
    }
    return toResponse(403, { error: { code: 'FORBIDDEN', message: 'This number does not have admin access.' } });
  }

  const response = toResponse(200, { data: withoutTokens(data) });
  setTokenCookies(response, data, 'admin');
  return response;
}
