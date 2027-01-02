import { todayISO, type CreatedInviteDTO, type ReceiptDTO, type ReminderResultDTO, type RoomDTO } from '@atlease/shared';
import { startOfMonth } from '../src/lib/dates';
import { notifyPaymentReceived } from '../src/modules/billing/receipt-notify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env';
import { WaMessage } from '../src/models/whatsapp';
import { api, bearer, createOwner, nextPhone, setupHostel, studentInput } from './helpers';

describe('admission link on WhatsApp', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    env.WHATSAPP_META_TOKEN = undefined;
    env.WHATSAPP_PHONE_NUMBER_ID = undefined;
  });

  it('sends the approved template with the name, hostel and form button', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const phone = nextPhone();
    const invite = (
      await api()
        .post(`/v1/hostels/${hostel.id}/invites`)
        .set(bearer(owner.token))
        .send({ name: 'Riya Sharma', phone, bedId: (rooms as RoomDTO[])[0]!.beds[0]!.id, admissionDate: '2026-12-10', expectedCheckoutDate: '2099-12-31' })
        .expect(201)
    ).body.data as CreatedInviteDTO;
    expect(invite.whatsappReady).toBe(false);
    const token = invite.link.split('/join/')[1]!;
    const send = (t: string) => api().post(`/v1/hostels/${hostel.id}/invites/${invite.id}/whatsapp`).set(bearer(owner.token)).send({ token: t });

    // Not set up yet: refused, nothing sent.
    expect((await send(token).expect(503)).body.error.code).toBe('WHATSAPP_NOT_SET_UP');

    env.WHATSAPP_META_TOKEN = 'test-token';
    env.WHATSAPP_PHONE_NUMBER_ID = '1000';
    const calls: Array<{ url: string; headers: Headers; body: Record<string, any> }> = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, headers: new Headers(init.headers), body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ messages: [{ id: 'wamid.auto-1' }] }), { status: 200 });
    });

    // Only someone holding the link's code can send it.
    await send('x'.repeat(43)).expect(404);
    expect(calls).toHaveLength(0);

    expect((await send(token).expect(200)).body.data).toEqual({ queued: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toMatch(/^https:\/\/graph\.facebook\.com\/v[\d.]+\/1000\/messages$/);
    expect(calls[0]!.headers.get('authorization')).toBe('Bearer test-token');
    // Kept in the live chat with its delivery, but never with the link's secret code.
    const saved = await WaMessage.findOne({ waMessageId: 'wamid.auto-1' }).lean();
    expect(saved).toMatchObject({ status: 'sent', templateName: 'admission_form_link', text: 'Riya Sharma · Sunrise Boys Hostel' });
    expect(JSON.stringify(saved)).not.toContain(token);
    expect(calls[0]!.body).toMatchObject({
      to: phone.replace('+', ''),
      type: 'template',
      template: {
        name: 'admission_form_link',
        language: { code: 'en' },
        components: [
          { type: 'body', parameters: [{ type: 'text', text: 'Riya Sharma' }, { type: 'text', text: 'Sunrise Boys Hostel' }] },
          { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: token }] },
        ],
      },
    });

    // WhatsApp refusing it shows as an error, not a silent success.
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: { code: 132001, message: 'template not found' } }), { status: 400 }));
    expect((await send(token).expect(502)).body.error.code).toBe('WHATSAPP_FAILED');
  });

  it('sends rent reminders on WhatsApp with name, hostel, month, amount and the pay link', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    await api()
      .post(`/v1/hostels/${hostel.id}/admissions`)
      .set(bearer(owner.token))
      .send({ student: studentInput({ name: 'Om Prakash' }), bedId: (rooms as RoomDTO[])[0]!.beds[0]!.id, admissionDate: startOfMonth(todayISO()), expectedCheckoutDate: '2099-12-31' })
      .expect(201);
    const remind = () => api().post('/v1/collections/reminders').set(bearer(owner.token)).send({ channels: ['whatsapp'] }).expect(200);

    // Not set up: skipped and said so.
    expect((await remind()).body.data as ReminderResultDTO).toMatchObject({ whatsappReady: false, whatsapp: { sent: 0, skipped: 1 } });

    env.WHATSAPP_META_TOKEN = 'test-token';
    env.WHATSAPP_PHONE_NUMBER_ID = '1000';
    const calls: Array<Record<string, any>> = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      calls.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ messages: [{ id: 'wamid.auto-2' }] }), { status: 200 });
    });
    expect((await remind()).body.data as ReminderResultDTO).toMatchObject({ whatsappReady: true, whatsapp: { sent: 1, failed: 0 } });
    const [body, button] = calls[0]!.template.components;
    expect(calls[0]!.template.name).toBe('payment_reminder');
    expect(body.parameters.map((p: { text: string }) => p.text)).toEqual(['Om', 'Sunrise Boys Hostel', expect.stringMatching(/^[A-Z][a-z]+ \d{4}$/), '6,500']);
    expect(button.parameters[0].text).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it('sends the payment confirmation with the receipt button', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const student = (
      await api()
        .post(`/v1/hostels/${hostel.id}/admissions`)
        .set(bearer(owner.token))
        .send({ student: studentInput({
            name: 'Gita Rani',
            guardians: [
              { name: 'Suresh Rani', relation: 'father', phone: '9876511111' },
              { name: 'Meena Rani', relation: 'mother', phone: '9876511111' },
              { name: 'Anil Gupta', relation: 'local_guardian', phone: '9876533333', address: 'Vijay Nagar' },
            ],
          }), bedId: (rooms as RoomDTO[])[0]!.beds[0]!.id, admissionDate: startOfMonth(todayISO()), expectedCheckoutDate: '2099-12-31' })
        .expect(201)
    ).body.data;
    const receipt = (await api().post(`/v1/students/${student.id}/payments`).set(bearer(owner.token)).send({ amount: 1_150_000, mode: 'upi' }).expect(201))
      .body.data as ReceiptDTO;
    expect((await notifyPaymentReceived(receipt.id)).whatsapp).toBe('skipped');

    env.WHATSAPP_META_TOKEN = 'test-token';
    env.WHATSAPP_PHONE_NUMBER_ID = '1000';
    const calls: Array<Record<string, any>> = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      calls.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ messages: [{ id: `wamid.receipt-${calls.length}` }] }), { status: 200 });
    });
    expect(await notifyPaymentReceived(receipt.id)).toMatchObject({ whatsapp: 'sent', parents: 1 });
    const [body, button] = calls[0]!.template.components;
    expect(calls[0]!.template.name).toBe('paymnt_cofrm');
    expect(body.parameters.map((p: { text: string }) => p.text)).toEqual([
      'Gita',
      'Sunrise Boys Hostel',
      '11,500',
      expect.stringMatching(/^[A-Z][a-z]+ \d{4}$/),
      receipt.receiptNumber,
    ]);
    expect(button.parameters[0].text).toBe(receipt.pdfUrl!.split('/r/')[1]);

    // The parents get it too: a shared number once, and not the local guardian.
    expect(calls).toHaveLength(2);
    expect(calls[1]!.to).toBe('919876511111');
    expect(calls[1]!.template.components[0].parameters[0].text).toBe('Suresh (parent of Gita)');
    expect(calls[1]!.template.components[1]).toEqual(button);
  });
});
