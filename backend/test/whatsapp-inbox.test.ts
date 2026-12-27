import type { RoomDTO } from '@atlease/shared';
import { createHmac } from 'node:crypto';
import { Readable } from 'node:stream';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env';
import { storage } from '../src/lib/storage';
import { WaChat, WaMessage } from '../src/models/whatsapp';
import { webhookSettled } from '../src/modules/whatsapp-inbox/inbox.routes';
import { api, bearer, createOwner, login, nextPhone, setupHostel, studentInput, SUPER_ADMIN_PHONE } from './helpers';

const SECRET = 'test-app-secret';
const VERIFY = 'test-verify-token-0123456789';
const PHONE_ID = '111222333';
const WABA = '999888777';
const API_URL = 'https://api.atlease.test';

/** One super admin login for the file: OTP requests per number are rate limited. */
let adminSession: Awaited<ReturnType<typeof login>> | null = null;
const superAdmin = async () => (adminSession ??= await login(SUPER_ADMIN_PHONE));

const bucket = new Map<string, { body: Buffer; contentType: string }>();

type Call = { url: string; method: string; json?: any; form?: FormData };
let calls: Call[] = [];
let wamidCounter = 0;

/** Meta's side: answers the Graph calls the inbox makes. */
function fakeMeta(templates: unknown[] = []) {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const call: Call = { url, method: init.method ?? 'GET' };
    if (typeof init.body === 'string') call.json = JSON.parse(init.body);
    if (init.body instanceof FormData) call.form = init.body;
    calls.push(call);
    const ok = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (url.endsWith(`/${PHONE_ID}/messages`)) {
      if (call.json?.status === 'read') return ok({ success: true });
      wamidCounter += 1;
      return ok({ messages: [{ id: `wamid.out${wamidCounter}` }] });
    }
    if (url.endsWith(`/${PHONE_ID}/media`)) return ok({ id: 'media-up-1' });
    if (url.includes('/message_templates')) return ok({ data: templates });
    if (url.endsWith('/media-in-1')) return ok({ url: 'https://lookaside.fbsbx.test/file1', mime_type: 'image/jpeg' });
    if (url === 'https://lookaside.fbsbx.test/file1') return new Response(Buffer.from('JPEGDATA'), { status: 200 });
    return new Response('{}', { status: 404 });
  });
}

const sign = (body: string) => `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`;

async function deliver(payload: unknown) {
  const body = JSON.stringify(payload);
  await api().post('/v1/webhooks/whatsapp').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(body)).send(body).expect(200);
  await webhookSettled();
}

const inbound = (from: string, message: Record<string, unknown>, name = 'Riya WA') => ({
  object: 'whatsapp_business_account',
  entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: PHONE_ID }, contacts: [{ wa_id: from, profile: { name } }], messages: [{ from, timestamp: String(Math.floor(Date.now() / 1000)), ...message }] } }] }],
});

const statusUpdate = (id: string, status: string, extra: Record<string, unknown> = {}) => ({
  object: 'whatsapp_business_account',
  entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: PHONE_ID }, statuses: [{ id, status, ...extra }] } }] }],
});

beforeAll(() => {
  vi.spyOn(storage, 'isConfigured').mockReturnValue(true);
  vi.spyOn(storage, 'put').mockImplementation(async (key, body, contentType) => {
    bucket.set(key, { body, contentType });
  });
  vi.spyOn(storage, 'get').mockImplementation(async (key) => {
    const file = bucket.get(key);
    if (!file) throw new Error('missing');
    return { body: Readable.from(file.body), contentType: file.contentType, size: file.body.length };
  });
});

afterAll(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  Object.assign(env, {
    WHATSAPP_APP_SECRET: SECRET,
    WHATSAPP_VERIFY_TOKEN: VERIFY,
    WHATSAPP_META_TOKEN: 'meta-token',
    WHATSAPP_PHONE_NUMBER_ID: PHONE_ID,
    WHATSAPP_WABA_ID: WABA,
    PUBLIC_API_URL: API_URL,
  });
  calls = [];
  bucket.clear();
  fakeMeta();
});

afterEach(() => {
  vi.unstubAllGlobals();
  Object.assign(env, {
    WHATSAPP_APP_SECRET: undefined,
    WHATSAPP_VERIFY_TOKEN: undefined,
    WHATSAPP_META_TOKEN: undefined,
    WHATSAPP_PHONE_NUMBER_ID: undefined,
    WHATSAPP_WABA_ID: undefined,
    PUBLIC_API_URL: undefined,
  });
});

describe('WhatsApp webhook', () => {
  it('verifies only with our verify token', async () => {
    const q = (token: string) => `/v1/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=ok123`;
    expect((await api().get(q(VERIFY)).expect(200)).text).toBe('ok123');
    await api().get(q('wrong')).expect(403);
    env.WHATSAPP_VERIFY_TOKEN = undefined;
    await api().get(q(VERIFY)).expect(403);
  });

  it('refuses unsigned or badly signed posts, and all posts without the app secret', async () => {
    const body = JSON.stringify(inbound('919811111111', { id: 'wamid.x', type: 'text', text: { body: 'hi' } }));
    await api().post('/v1/webhooks/whatsapp').set('Content-Type', 'application/json').send(body).expect(401);
    await api().post('/v1/webhooks/whatsapp').set('Content-Type', 'application/json').set('X-Hub-Signature-256', `sha256=${'0'.repeat(64)}`).send(body).expect(401);
    env.WHATSAPP_APP_SECRET = undefined;
    await api().post('/v1/webhooks/whatsapp').set('Content-Type', 'application/json').set('X-Hub-Signature-256', 'sha256=00').send(body).expect(503);
    expect(await WaMessage.countDocuments({ waMessageId: 'wamid.x' })).toBe(0);
  });

  it('saves a message once, matched to the tenant with that number', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const phone = nextPhone();
    await api()
      .post(`/v1/hostels/${hostel.id}/admissions`)
      .set(bearer(owner.token))
      .send({ student: studentInput({ name: 'Riya Sharma', phone }), bedId: (rooms as RoomDTO[])[0]!.beds[0]!.id, admissionDate: '2026-12-01', expectedCheckoutDate: '2099-12-31' })
      .expect(201);
    const waId = phone.slice(1);
    const payload = inbound(waId, { id: `wamid.in-${waId}`, type: 'text', text: { body: 'Hello, is the rent due?' } });
    await deliver(payload);
    await deliver(payload); // Meta delivers again.

    const chat = await WaChat.findOne({ waId }).lean();
    expect(chat).toMatchObject({ profileName: 'Riya WA', unreadCount: 1, lastMessageText: 'Hello, is the rent due?', lastMessageDirection: 'in' });
    expect(String(chat!.organizationId)).toBe(owner.organizationId);
    expect(await WaMessage.countDocuments({ chatId: chat!._id })).toBe(1);

    const admin = await superAdmin();
    await api().get('/v1/platform/whatsapp/inbox/chats').set(bearer(owner.token)).expect(403);
    const list = (await api().get('/v1/platform/whatsapp/inbox/chats?q=Riya Sharma').set(bearer(admin.accessToken)).expect(200)).body.data;
    expect(list.chats).toHaveLength(1);
    expect(list.chats[0]).toMatchObject({ studentName: 'Riya Sharma', hostelName: 'Sunrise Boys Hostel', unreadCount: 1, canReply: true });

    // Opening the chat clears unread and sends the blue ticks.
    const opened = (await api().get(`/v1/platform/whatsapp/inbox/chats/${list.chats[0].id}/messages`).set(bearer(admin.accessToken)).expect(200)).body.data;
    expect(opened.messages.map((m: { text: string }) => m.text)).toEqual(['Hello, is the rent due?']);
    expect(opened.chat.unreadCount).toBe(0);
    expect(calls.find((c) => c.json?.status === 'read')?.json).toMatchObject({ message_id: `wamid.in-${waId}` });
  });

  it('copies an incoming photo to storage and serves it on a signed link', async () => {
    const waId = nextPhone().slice(1);
    await deliver(inbound(waId, { id: `wamid.img-${waId}`, type: 'image', image: { id: 'media-in-1', mime_type: 'image/jpeg', caption: 'my receipt' } }));
    const msg = await WaMessage.findOne({ waMessageId: `wamid.img-${waId}` }).lean();
    expect(msg).toMatchObject({ type: 'image', text: 'my receipt', mimeType: 'image/jpeg', fileSize: 8 });
    expect(bucket.get(msg!.mediaKey!)?.body.toString()).toBe('JPEGDATA');
    expect((await WaChat.findOne({ waId }).lean())!.lastMessageText).toBe('📷 Photo: my receipt');

    const admin = await superAdmin();
    const chat = await WaChat.findOne({ waId }).lean();
    const { messages } = (await api().get(`/v1/platform/whatsapp/inbox/chats/${chat!._id}/messages`).set(bearer(admin.accessToken)).expect(200)).body.data;
    const link = new URL(messages[0].mediaUrl);
    expect(link.origin).toBe(API_URL);
    const file = await api().get(link.pathname + link.search).buffer(true).expect(200);
    expect(file.headers['content-type']).toBe('image/jpeg');
    expect(file.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(Buffer.from(file.body).toString()).toBe('JPEGDATA');
    await api().get(link.pathname + link.search.replace(/sig=[^&]+/, 'sig=forged')).expect(403);
  });
});

describe('WhatsApp replies', () => {
  async function chatWithInbound() {
    const waId = nextPhone().slice(1);
    await deliver(inbound(waId, { id: `wamid.hi-${waId}`, type: 'text', text: { body: 'Hi' } }));
    const chat = (await WaChat.findOne({ waId }).lean())!;
    return { waId, chatId: String(chat._id), admin: await superAdmin() };
  }

  it('sends text, ranks statuses and never moves them back', async () => {
    const { waId, chatId, admin } = await chatWithInbound();
    const sent = (await api().post(`/v1/platform/whatsapp/inbox/chats/${chatId}/messages`).set(bearer(admin.accessToken)).send({ text: 'Yes, by the 5th' }).expect(201)).body.data.message;
    expect(sent).toMatchObject({ direction: 'out', status: 'sent', text: 'Yes, by the 5th' });
    expect(calls.at(-1)!.json).toMatchObject({ to: waId, type: 'text', text: { body: 'Yes, by the 5th' } });
    const wamid = (await WaMessage.findById(sent.id).lean())!.waMessageId!;

    await deliver(statusUpdate(wamid, 'read'));
    await deliver(statusUpdate(wamid, 'delivered')); // Late, out of order.
    expect((await WaMessage.findById(sent.id).lean())!.status).toBe('read');
    expect((await WaChat.findById(chatId).lean())!.lastMessageStatus).toBe('read');

    const second = (await api().post(`/v1/platform/whatsapp/inbox/chats/${chatId}/messages`).set(bearer(admin.accessToken)).send({ text: 'Thanks' }).expect(201)).body.data.message;
    const wamid2 = (await WaMessage.findById(second.id).lean())!.waMessageId!;
    await deliver(statusUpdate(wamid2, 'failed', { errors: [{ code: 131026, title: 'Message undeliverable' }] }));
    expect(await WaMessage.findById(second.id).lean()).toMatchObject({ status: 'failed', error: 'Message undeliverable' });
  });

  it('allows free text only within 24 hours of their last message', async () => {
    const { chatId, admin } = await chatWithInbound();
    await WaChat.updateOne({ _id: chatId }, { lastInboundAt: new Date(Date.now() - 25 * 3600_000) });
    const res = await api().post(`/v1/platform/whatsapp/inbox/chats/${chatId}/messages`).set(bearer(admin.accessToken)).send({ text: 'late' }).expect(400);
    expect(res.body.error.code).toBe('WINDOW_CLOSED');
    await api().post(`/v1/platform/whatsapp/inbox/chats/${chatId}/upload-link`).set(bearer(admin.accessToken)).expect(400);
    expect(calls.filter((c) => c.json?.type === 'text')).toHaveLength(0);
  });

  it('sends a file on a signed upload link: uploaded to Meta, then sent by media id', async () => {
    const { waId, chatId, admin } = await chatWithInbound();
    const { url } = (await api().post(`/v1/platform/whatsapp/inbox/chats/${chatId}/upload-link`).set(bearer(admin.accessToken)).expect(200)).body.data;
    const path = new URL(url);
    const pdf = Buffer.from('%PDF-1.4 test');
    const res = await api()
      .post(path.pathname + path.search)
      .set('Content-Type', 'application/pdf')
      .set('X-File-Name', encodeURIComponent('Rent receipt.pdf'))
      .set('X-Caption', encodeURIComponent('Your receipt'))
      .send(pdf)
      .expect(201);
    expect(res.body.data.message).toMatchObject({ type: 'document', fileName: 'Rent receipt.pdf', text: 'Your receipt', status: 'sent' });
    expect(calls.some((c) => c.url.endsWith(`/${PHONE_ID}/media`) && c.form)).toBe(true);
    expect(calls.at(-1)!.json).toMatchObject({ to: waId, type: 'document', document: { id: 'media-up-1', caption: 'Your receipt', filename: 'Rent receipt.pdf' } });

    // A tampered link is refused, and a photo over 5 MB too.
    await api().post(path.pathname + path.search.replace(/uid=[^&]+/, 'uid=000000000000000000000000')).set('Content-Type', 'application/pdf').send(pdf).expect(403);
    const big = await api().post(path.pathname + path.search).set('Content-Type', 'image/jpeg').send(Buffer.alloc(5 * 1024 * 1024 + 1)).expect(400);
    expect(big.body.error.code).toBe('FILE_TOO_LARGE');
  });

  it('lists approved templates only, and opens a new chat with one', async () => {
    fakeMeta([
      {
        name: 'payment_reminder', language: 'en', status: 'APPROVED', category: 'UTILITY',
        components: [
          { type: 'BODY', text: 'Hello {{1}}, rent of Rs {{2}} is due.' },
          { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'Pay rent', url: 'https://www.atlease.co.in/pay/{{1}}' }] },
        ],
      },
      { name: 'login_otp', language: 'en', status: 'APPROVED', category: 'AUTHENTICATION', components: [{ type: 'BODY', text: '{{1}} is your code' }] },
      { name: 'draft_one', language: 'en', status: 'PENDING', category: 'UTILITY', components: [{ type: 'BODY', text: 'x' }] },
      { name: 'promo_photo', language: 'en', status: 'APPROVED', category: 'MARKETING', components: [{ type: 'HEADER', format: 'IMAGE' }, { type: 'BODY', text: 'Offer' }] },
    ]);
    const admin = await superAdmin();
    const templates = (await api().get('/v1/platform/whatsapp/inbox/templates').set(bearer(admin.accessToken)).expect(200)).body.data;
    expect(templates.map((t: { name: string; supported: boolean }) => [t.name, t.supported])).toEqual([
      ['payment_reminder', true],
      ['promo_photo', true],
    ]);

    const phone = nextPhone();
    const send = (body: Record<string, unknown>) => api().post('/v1/platform/whatsapp/inbox/chats').set(bearer(admin.accessToken)).send({ phone, name: 'payment_reminder', language: 'en', ...body });
    await send({ params: ['Ravi'] }).expect(400);
    await send({ params: ['Ravi', '6,500'] }).expect(400); // the link's end is missing
    const res = (await send({ params: ['Ravi', '6,500'], linkParam: 'abc123' }).expect(201)).body.data;
    expect(res.message).toMatchObject({ type: 'template', text: 'Hello Ravi, rent of Rs 6,500 is due.', status: 'sent' });
    expect(calls.at(-1)!.json).toMatchObject({
      messaging_account_id: WABA,
      to: phone.slice(1),
      type: 'template',
      template: {
        name: 'payment_reminder',
        components: [
          { type: 'body', parameters: [{ type: 'text', text: 'Ravi' }, { type: 'text', text: '6,500' }] },
          { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: 'abc123' }] },
        ],
      },
    });
    // A photo header needs its photo with every message.
    const photo = { name: 'promo_photo', params: [] };
    await send(photo).expect(400);
    const sent = (await send({ ...photo, media: { id: '777', fileName: 'room.jpg' } }).expect(201)).body.data;
    expect(sent.message.text).toBe('📷 Photo\n\nOffer');
    expect(calls.at(-1)!.json.template.components).toEqual([{ type: 'header', parameters: [{ type: 'image', image: { id: '777' } }] }]);

    // Bulk: each number gets its own values and result; a bad or repeated one stops nobody.
    const [a, b] = [nextPhone(), nextPhone()];
    const before = calls.filter((c) => c.url.endsWith('/messages')).length;
    const bulk = (body: Record<string, unknown>) => api().post('/v1/platform/whatsapp/inbox/bulk').set(bearer(admin.accessToken)).send({ name: 'payment_reminder', language: 'en', ...body });
    const to = (p: string, name: string) => ({ phone: p, params: [name, '6,500'], linkParam: 'abc' });
    const { results } = (await bulk({ recipients: [to(a, 'Asha'), to('12', 'Bad'), to(a, 'Again'), { phone: b, params: ['Binu'] }, to(b, 'Never')] }).expect(200)).body.data;
    expect(results.map((r: { ok: boolean }) => r.ok)).toEqual([true, false, false, false, false]);
    const bulkSends = calls.filter((c) => c.url.endsWith('/messages')).slice(before);
    expect(bulkSends).toHaveLength(1);
    expect(bulkSends[0]!.json).toMatchObject({ to: a.slice(1), template: { components: [{ parameters: [{ text: 'Asha' }, { text: '6,500' }] }, {}] } });
    await bulk({ recipients: [] }).expect(400);
    await bulk({ recipients: Array.from({ length: 21 }, () => to(a, 'x')) }).expect(400);

    // Not written yet, so free text stays closed.
    const chat = (await api().get(`/v1/platform/whatsapp/inbox/chats/${res.chatId}/messages`).set(bearer(admin.accessToken)).expect(200)).body.data.chat;
    expect(chat.canReply).toBe(false);
  });
});
