import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env';
import { api, bearer, login, SUPER_ADMIN_PHONE } from './helpers';

const WABA = '999888777';
const template = { id: '555', name: 'payment_reminder', language: 'en', status: 'APPROVED', category: 'UTILITY' };
const form = { name: 'payment_reminder', language: 'en', category: 'UTILITY', body: 'Hello {{1}} 👋 rent is due.', bodyExamples: ['Ravi'], buttons: [] };

describe('editing a WhatsApp template', () => {
  let edits: { url: string; json: unknown }[] = [];
  let onMeta = [template];
  const before = { token: env.WHATSAPP_META_TOKEN, waba: env.WHATSAPP_WABA_ID, phone: env.WHATSAPP_PHONE_NUMBER_ID };

  beforeEach(() => {
    edits = [];
    onMeta = [template];
    Object.assign(env, { WHATSAPP_META_TOKEN: 'test-token', WHATSAPP_WABA_ID: WABA, WHATSAPP_PHONE_NUMBER_ID: '111' });
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      if (url.includes(`/${WABA}/message_templates?`)) return new Response(JSON.stringify({ data: onMeta }));
      edits.push({ url, json: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ success: true }));
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    Object.assign(env, { WHATSAPP_META_TOKEN: before.token, WHATSAPP_WABA_ID: before.waba, WHATSAPP_PHONE_NUMBER_ID: before.phone });
  });

  it('sends the new text to Meta, only for our own template that can be edited', async () => {
    const admin = await login(SUPER_ADMIN_PHONE);
    const put = (id: string, body: object = form) => api().put(`/v1/platform/whatsapp/templates/${id}`).set(bearer(admin.accessToken)).send(body);

    await api().put('/v1/platform/whatsapp/templates/555').send(form).expect(401);
    await put('666').expect(404);
    await put('555', { ...form, bodyExamples: [] }).expect(400);
    onMeta = [{ ...template, status: 'PENDING' }];
    await put('555').expect(400);
    expect(edits).toHaveLength(0);

    onMeta = [template];
    await put('555').expect(200);
    expect(edits).toHaveLength(1);
    expect(edits[0]!.url).toMatch(/\/555$/);
    expect(edits[0]!.json).toEqual({ components: [{ type: 'BODY', text: form.body, example: { body_text: [['Ravi']] } }] });
  });
});
