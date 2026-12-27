import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env';
import { api, bearer, login, SUPER_ADMIN_PHONE } from './helpers';

const WABA = '999888777';
const template = { id: '555', name: 'payment_reminder', language: 'en', status: 'APPROVED', category: 'UTILITY' };
const form = { name: 'payment_reminder', language: 'en', category: 'UTILITY', body: 'Hello {{1}} 👋 rent is due.', bodyExamples: ['Ravi'], buttons: [] };

describe('WhatsApp templates on Meta', () => {
  let session: Awaited<ReturnType<typeof login>> | null = null;
  const superAdmin = async () => (session ??= await login(SUPER_ADMIN_PHONE));
  let uploads: { url: string; headers: Headers; size: number }[] = [];
  let mediaUploads = 0;
  let edits: { url: string; json: unknown }[] = [];
  let onMeta: object[] = [template];
  const before = { token: env.WHATSAPP_META_TOKEN, waba: env.WHATSAPP_WABA_ID, phone: env.WHATSAPP_PHONE_NUMBER_ID, api: env.PUBLIC_API_URL };

  beforeEach(() => {
    edits = [];
    uploads = [];
    onMeta = [template];
    Object.assign(env, { WHATSAPP_META_TOKEN: 'test-token', WHATSAPP_WABA_ID: WABA, WHATSAPP_PHONE_NUMBER_ID: '111', PUBLIC_API_URL: 'https://api.atlease.test' });
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      if (url.includes(`/${WABA}/message_templates?`)) return new Response(JSON.stringify({ data: onMeta }));
      if (url.includes('/app?')) return new Response(JSON.stringify({ id: '4242' }));
      if (url.includes('/4242/uploads?')) return new Response(JSON.stringify({ id: 'upload:abc?sig=xyz' }));
      if (url.endsWith('/upload:abc?sig=xyz')) {
        uploads.push({ url, headers: new Headers(init.headers), size: (init.body as Uint8Array).length });
        return new Response(JSON.stringify({ h: '4::handle' }));
      }
      if (url.endsWith('/111/media')) mediaUploads += 1;
      if (url.endsWith('/111/media')) return new Response(JSON.stringify({ id: '777' }));
      if (String(url) === 'https://scontent.whatsapp.net/v/sample.jpg') return new Response(Buffer.from('OLDJPEG'));
      edits.push({ url, json: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ success: true }));
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    Object.assign(env, { WHATSAPP_META_TOKEN: before.token, WHATSAPP_WABA_ID: before.waba, WHATSAPP_PHONE_NUMBER_ID: before.phone, PUBLIC_API_URL: before.api });
  });

  it('sends the new text to Meta, only for our own template that can be edited', async () => {
    const admin = await superAdmin();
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

  it('makes, edits and tests a template with a photo on top', async () => {
    const admin = await superAdmin();
    const post = (path: string, body: object) => api().post(`/v1/platform/whatsapp${path}`).set(bearer(admin.accessToken)).send(body);
    const upload = async (use: string, type = 'image/jpeg') => {
      const { url } = (await post('/file-link', { use }).expect(200)).body.data;
      return api().post(url.replace('https://api.atlease.test', '')).set('Content-Type', type).set('X-File-Name', 'room.jpg').send(Buffer.from('JPEGDATA'));
    };
    const photo = { ...form, headerFormat: 'IMAGE' };

    // A link for one use is no good for the other, and only header file types pass.
    const { url } = (await post('/file-link', { use: 'send' }).expect(200)).body.data;
    await api().post(url.replace('https://api.atlease.test', '').replace('/send?', '/sample?')).set('Content-Type', 'image/jpeg').send(Buffer.from('x')).expect(403);
    expect((await upload('sample', 'image/gif')).status).toBe(400);

    const sample = await upload('sample');
    expect(sample.body.data).toEqual({ id: '4::handle', fileName: 'room.jpg' });
    expect(uploads[0]!.headers.get('authorization')).toBe('OAuth test-token');
    expect(uploads[0]!.headers.get('file_offset')).toBe('0');
    expect(uploads[0]!.size).toBe(8);

    await post('/templates', photo).expect(400); // no file
    await post('/templates', { ...photo, headerHandle: '4::handle' }).expect(201);
    const header = { type: 'HEADER', format: 'IMAGE', example: { header_handle: ['4::handle'] } };
    expect((edits.at(-1)!.json as { components: object[] }).components[0]).toEqual(header);

    // Edit without a new file: the one on Meta is uploaded again. A link elsewhere is never opened.
    const put = () => api().put('/v1/platform/whatsapp/templates/555').set(bearer(admin.accessToken)).send(photo);
    const withSample = (link: string) => [{ ...template, components: [{ type: 'HEADER', format: 'IMAGE', example: { header_handle: [link] } }, { type: 'BODY', text: 'Hello {{1}} x' }] }];
    onMeta = withSample('https://evil.test/whatsapp.net');
    await put().expect(400);
    onMeta = withSample('https://scontent.whatsapp.net/v/sample.jpg');
    await put().expect(200);
    expect(uploads.at(-1)!.size).toBe(7);
    expect((edits.at(-1)!.json as { components: object[] }).components[0]).toEqual(header);

    const media = (await upload('send')).body.data;
    const test = { name: 'payment_reminder', language: 'en', phone: '9876543210', params: ['Ravi'] };
    const sentHeader = () => (edits.at(-1)!.json as { template: { components: object[] } }).template.components[0];
    // No file chosen: the template's own is used, and uploaded only once.
    mediaUploads = 0;
    await post('/test', test).expect(200);
    await post('/test', test).expect(200);
    expect(mediaUploads).toBe(1);
    expect(sentHeader()).toEqual({ type: 'header', parameters: [{ type: 'image', image: { id: '777' } }] });
    onMeta = withSample('https://evil.test/a.jpg');
    await post('/test', test).expect(400);
    await post('/test', { ...test, media }).expect(200);
    expect(sentHeader()).toEqual({ type: 'header', parameters: [{ type: 'image', image: { id: '777' } }] });
  });
});
