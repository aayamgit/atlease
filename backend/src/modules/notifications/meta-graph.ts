/**
 * Calls Meta's WhatsApp Cloud API (graph.facebook.com) with the Atlease WhatsApp token.
 * Meta's own error text is passed on, so the admin sees why a template was refused.
 */
import { env } from '../../config/env';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';

export const metaReady = () => Boolean(env.WHATSAPP_META_TOKEN && env.WHATSAPP_WABA_ID && env.WHATSAPP_PHONE_NUMBER_ID);

export function metaIds(): { wabaId: string; phoneNumberId: string } {
  if (!env.WHATSAPP_META_TOKEN || !env.WHATSAPP_WABA_ID || !env.WHATSAPP_PHONE_NUMBER_ID) {
    throw new AppError(503, 'WHATSAPP_NOT_SET_UP', 'Set WHATSAPP_META_TOKEN, WHATSAPP_WABA_ID and WHATSAPP_PHONE_NUMBER_ID on the server first.');
  }
  return { wabaId: env.WHATSAPP_WABA_ID, phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID };
}

type MetaError = { message?: string; error_user_title?: string; error_user_msg?: string; code?: number; error_data?: { details?: string } };

export async function metaGraph<T = Record<string, unknown>>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  metaIds();
  const url = `https://graph.facebook.com/${env.WHATSAPP_API_VERSION}/${path}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${env.WHATSAPP_META_TOKEN}`,
        ...(init.body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
  } catch (err) {
    logger.error({ err, path }, 'Meta request failed');
    throw new AppError(502, 'META_UNREACHABLE', 'Could not reach Meta. Please try again.');
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: MetaError };
  if (!res.ok || data.error) {
    const e = data.error ?? {};
    const text = e.error_user_msg || e.error_data?.details || e.message || `Meta refused the request (${res.status})`;
    logger.warn({ status: res.status, path, code: e.code, message: e.message }, 'Meta refused the request');
    throw new AppError(res.status >= 500 ? 502 : 400, 'META_ERROR', e.code ? `${text} (Meta code ${e.code})` : text);
  }
  return data;
}
