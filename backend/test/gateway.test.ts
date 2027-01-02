import {
  todayISO,
  type GatewayOrderDTO,
  type GatewayOrderResultDTO,
  type InvitePaymentDTO,
  type PaymentGatewaysDTO,
  type StudentAccountDTO,
} from '@atlease/shared';
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startOfMonth } from '../src/lib/dates';
import { GatewayConfig, Payment } from '../src/models/finance';
import { getSmsProvider, type ReminderSms } from '../src/modules/auth/sms';
import { api, bearer, createOwner, login, setupHostel, studentInput, SUPER_ADMIN_PHONE } from './helpers';

const APP_ID = 'TEST_APP_ID_123';
const SECRET = 'cfsk_ma_test_secret_key_9876';
/** A second Cashfree account, for a hostel whose money goes elsewhere. */
const APP_ID_2 = 'TEST_APP_ID_LAKE';
const SECRET_2 = 'cfsk_ma_test_lake_secret_5432';
const ACCOUNTS: Record<string, string> = { [APP_ID]: SECRET, [APP_ID_2]: SECRET_2 };

/** A stand-in for Cashfree's PG API, answering the calls our client makes. */
function fakeCashfree() {
  const orders = new Map<string, { order: Record<string, unknown>; payments: Array<Record<string, unknown>>; appId: string }>();
  const linksAllowed = { value: true };
  const links = new Map<string, { body: Record<string, unknown>; orders: string[]; appId: string }>();
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  const fetchImpl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (!url.hostname.endsWith('cashfree.com')) throw new Error(`Unexpected request to ${url.href}`);
    const headers = new Headers(init?.headers);
    if (headers.get('x-api-version') === null) return json(400, { message: 'x-api-version missing' });
    const clientId = headers.get('x-client-id') ?? '';
    if (!ACCOUNTS[clientId] || ACCOUNTS[clientId] !== headers.get('x-client-secret')) {
      return json(401, { code: 'authentication_error', message: 'authentication Failed' });
    }
    // Each Cashfree account sees only its own orders.
    const own = <T extends { appId: string }>(entry: T | undefined) => (entry?.appId === clientId ? entry : undefined);
    const path = url.pathname.replace(/^\/pg/, '');
    if (init?.method === 'POST' && path === '/orders') {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      const order = {
        cf_order_id: 2_149_460_581,
        order_id: body.order_id,
        order_amount: body.order_amount,
        order_status: 'ACTIVE',
        payment_session_id: `session_${String(body.order_id)}`,
        customer_details: body.customer_details,
        order_meta: body.order_meta,
      };
      orders.set(String(body.order_id), { order, payments: [], appId: clientId });
      return json(200, order);
    }
    if (init?.method === 'POST' && path === '/links') {
      if (!linksAllowed.value) return json(400, { code: 'link_creation_api', message: 'link_creation_api is not enabled or approved. Please reach out to care@cashfree.com.' });
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      links.set(String(body.link_id), { body, orders: [], appId: clientId });
      return json(200, { link_id: body.link_id, link_status: 'ACTIVE', link_url: `https://payments.cashfree.com/links/${String(body.link_id)}` });
    }
    const linkMatch = /^\/links\/([^/]+)\/orders$/.exec(path);
    if (linkMatch) {
      const entry = own(links.get(decodeURIComponent(linkMatch[1]!)));
      return entry ? json(200, entry.orders.map((order_id) => ({ order_id }))) : json(404, { code: 'link_not_found', message: 'link not found' });
    }
    const paymentsMatch = /^\/orders\/([^/]+)\/payments$/.exec(path);
    if (paymentsMatch) {
      const entry = own(orders.get(decodeURIComponent(paymentsMatch[1]!)));
      return entry ? json(200, entry.payments) : json(404, { code: 'order_not_found', message: 'order not found' });
    }
    const orderMatch = /^\/orders\/([^/]+)$/.exec(path);
    if (orderMatch) {
      const entry = own(orders.get(decodeURIComponent(orderMatch[1]!)));
      return entry ? json(200, entry.order) : json(404, { code: 'order_not_found', message: 'order not found' });
    }
    return json(404, { message: 'not found' });
  };

  let paymentCount = 0;
  /** The student completes (or fails) payment on Cashfree's page. */
  const pay = (orderId: string, status: 'SUCCESS' | 'FAILED' = 'SUCCESS') => {
    const entry = orders.get(orderId);
    if (!entry) throw new Error(`no order ${orderId}`);
    const payment = {
      // Cashfree payment ids are unique across all accounts.
      cf_payment_id: `${5_114_910_000 + paymentCount++}`,
      order_id: orderId,
      payment_status: status,
      payment_amount: entry.order.order_amount,
      payment_time: new Date().toISOString(),
      payment_group: 'upi',
      payment_message: status === 'SUCCESS' ? 'Transaction successful' : 'Payment failed',
      bank_reference: '234567890123',
    };
    entry.payments.unshift(payment);
    if (status === 'SUCCESS') entry.order.order_status = 'PAID';
    return payment;
  };

  /** Someone pays on a link: Cashfree makes its own order for it. */
  const payLink = (linkId: string, status: 'SUCCESS' | 'FAILED' = 'SUCCESS') => {
    const link = links.get(linkId);
    if (!link) throw new Error(`no link ${linkId}`);
    const orderId = `CFPay_${linkId}_${link.orders.length}`;
    orders.set(orderId, { order: { order_id: orderId, order_amount: link.body.link_amount }, payments: [], appId: link.appId });
    link.orders.push(orderId);
    return pay(orderId, status);
  };

  return { fetchImpl, linksAllowed, orders, links, pay, payLink };
}

const cashfree = fakeCashfree();
beforeAll(() => vi.stubGlobal('fetch', cashfree.fetchImpl));
afterAll(() => vi.unstubAllGlobals());

function signedWebhook(orgId: string, body: string, secret = SECRET) {
  const timestamp = String(Date.now());
  const signature = createHmac('sha256', secret).update(`${timestamp}${body}`).digest('base64');
  return api()
    .post(`/v1/webhooks/cashfree/${orgId}`)
    .set('Content-Type', 'application/json')
    .set('x-webhook-timestamp', timestamp)
    .set('x-webhook-signature', signature)
    .set('x-webhook-version', '2025-01-01')
    .send(body);
}

describe('Cashfree online payments', () => {
  it('connects the owner account, takes a payment once and refuses forged webhooks', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const input = studentInput();
    const admitted = await api()
      .post(`/v1/hostels/${hostel.id}/admissions`)
      .set(bearer(owner.token))
      // Joining on the 1st gives a full month's rent: 5,000 caution + 6,500 rent.
      .send({ expectedCheckoutDate: '2099-12-31', student: input, bedId: rooms[0]!.beds[0]!.id, admissionDate: startOfMonth(todayISO()) })
      .expect(201);
    const studentToken = (await login(input.phone as string)).accessToken;

    // Not connected yet.
    const notReady = await api().post('/v1/my/payments/orders').set(bearer(studentToken)).send({}).expect(409);
    expect(notReady.body.error.code).toBe('PAYMENTS_NOT_CONFIGURED');

    // Owners cannot add keys: only the super admin does, from the admin panel.
    await api()
      .put('/v1/organization/payment-gateway')
      .set(bearer(owner.token))
      .send({ environment: 'sandbox', appId: APP_ID, secretKey: SECRET })
      .expect(404);
    await api()
      .put(`/v1/platform/organizations/${owner.organizationId}/payment-gateway`)
      .set(bearer(owner.token))
      .send({ environment: 'sandbox', appId: APP_ID, secretKey: SECRET })
      .expect(403);
    const admin = await login(SUPER_ADMIN_PHONE);
    const gatewayUrl = `/v1/platform/organizations/${owner.organizationId}/payment-gateway`;

    // Wrong keys are refused; right keys are stored with only the last 4 digits shown.
    const wrong = await api()
      .put(gatewayUrl)
      .set(bearer(admin.accessToken))
      .send({ environment: 'sandbox', appId: APP_ID, secretKey: 'cfsk_wrong_secret_000' })
      .expect(400);
    expect(wrong.body.error.code).toBe('GATEWAY_CREDENTIALS_INVALID');
    const saved = await api()
      .put(gatewayUrl)
      .set(bearer(admin.accessToken))
      .send({ environment: 'sandbox', appId: APP_ID, secretKey: SECRET })
      .expect(200);
    expect(saved.body.data).toMatchObject({ configured: true, appId: APP_ID, secretLast4: '9876', environment: 'sandbox' });
    expect(JSON.stringify(saved.body)).not.toContain(SECRET);
    await api().get('/v1/organization/payment-gateway').set(bearer(studentToken)).expect(403);
    const status = await api().get('/v1/organization/payment-gateway').set(bearer(owner.token)).expect(200);
    expect(status.body.data).toMatchObject({ configured: true, environment: 'sandbox' });

    // The student pays everything they owe.
    const before = (await api().get('/v1/my/account').set(bearer(studentToken)).expect(200)).body.data as StudentAccountDTO;
    expect(before).toMatchObject({ onlinePayments: true, outstanding: 1_150_000 });
    const order = (await api().post('/v1/my/payments/orders').set(bearer(studentToken)).send({}).expect(201)).body
      .data as GatewayOrderDTO;
    expect(order).toMatchObject({ amount: 1_150_000, environment: 'sandbox', paymentSessionId: `session_${order.orderId}` });
    expect(cashfree.orders.get(order.orderId)?.order).toMatchObject({
      order_amount: 11_500,
      customer_details: { customer_phone: (input.phone as string).slice(3) },
      order_meta: { payment_methods: 'upi' },
    });

    // Before paying, the app's check finds nothing.
    const pending = (await api().post(`/v1/my/payments/orders/${order.orderId}/verify`).set(bearer(studentToken)).expect(200))
      .body.data as GatewayOrderResultDTO;
    expect(pending).toMatchObject({ status: 'active', receipt: null });

    const cfPayment = cashfree.pay(order.orderId);
    const body = JSON.stringify({
      data: {
        order: { order_id: order.orderId, order_amount: 11500.0, order_currency: 'INR' },
        payment: { cf_payment_id: cfPayment.cf_payment_id, payment_status: 'SUCCESS', payment_amount: 11500.0 },
      },
      event_time: new Date().toISOString(),
      type: 'PAYMENT_SUCCESS_WEBHOOK',
    });

    // A webhook signed with the wrong key changes nothing.
    await signedWebhook(owner.organizationId, body, 'not-the-secret').expect(401);
    expect(await Payment.countDocuments({ mode: 'cashfree' })).toBe(0);

    // The real webhook records the payment; duplicates and the app's own check do not add more.
    await signedWebhook(owner.organizationId, body).expect(200);
    await signedWebhook(owner.organizationId, body).expect(200);
    const verified = (await api().post(`/v1/my/payments/orders/${order.orderId}/verify`).set(bearer(studentToken)).expect(200))
      .body.data as GatewayOrderResultDTO;
    expect(verified.status).toBe('paid');
    expect(verified.receipt).toMatchObject({ amount: 1_150_000, mode: 'cashfree', reference: cfPayment.cf_payment_id });
    expect(await Payment.countDocuments({ mode: 'cashfree' })).toBe(1);

    const after = (await api().get(`/v1/students/${admitted.body.data.id}/account`).set(bearer(owner.token)).expect(200)).body
      .data as StudentAccountDTO;
    expect(after).toMatchObject({ outstanding: 0, cautionHeld: 500_000 });

    // Online money is refunded through Cashfree, never cancelled in Atlease.
    const refused = await api()
      .post(`/v1/payments/${verified.receipt?.id}/void`)
      .set(bearer(owner.token))
      .send({ reason: 'Trying to cancel' })
      .expect(409);
    expect(refused.body.error.code).toBe('ONLINE_PAYMENT');

    // Nothing left to pay.
    const nothing = await api().post('/v1/my/payments/orders').set(bearer(studentToken)).send({}).expect(400);
    expect(nothing.body.error.code).toBe('NOTHING_TO_PAY');
  });

  it('takes a payment on a Cashfree link from the tenant’s page, once, and only what they owe', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const student = (
      await api()
        .post(`/v1/hostels/${hostel.id}/admissions`)
        .set(bearer(owner.token))
        .send({ expectedCheckoutDate: '2099-12-31', student: studentInput(), bedId: rooms[0]!.beds[0]!.id, admissionDate: startOfMonth(todayISO()) })
        .expect(201)
    ).body.data.id as string;
    const sent: ReminderSms[] = [];
    const sms = vi.spyOn(getSmsProvider(), 'sendReminder').mockImplementation(async (_phone, r) => void sent.push(r));
    await api().post('/v1/collections/reminders').set(bearer(owner.token)).send({ channels: ['sms'] }).expect(200);
    sms.mockRestore();
    const pay = `/v1/public/pay/${sent[0]!.link.split('/pay/')[1]!}`;
    expect((await api().post(`${pay}/cashfree-link`).expect(409)).body.error.code).toBe('PAYMENTS_NOT_CONFIGURED');
    expect((await api().post(`${pay}/cashfree-link/check`).expect(200)).body.data).toBeNull();

    const admin = await login(SUPER_ADMIN_PHONE);
    await api()
      .put(`/v1/platform/organizations/${owner.organizationId}/payment-gateway`)
      .set(bearer(admin.accessToken))
      .send({ environment: 'sandbox', appId: APP_ID, secretKey: SECRET })
      .expect(200);

    // An account Cashfree has not allowed links for: the page stops offering them for an hour.
    const offered = async () => ((await api().get(pay).expect(200)).body.data as InvitePaymentDTO).onlinePayments;
    expect(await offered()).toBe(true);
    cashfree.linksAllowed.value = false;
    expect((await api().post(`${pay}/cashfree-link`).expect(409)).body.error.code).toBe('PAY_LINKS_OFF');
    expect(await offered()).toBe(false);
    await GatewayConfig.updateOne({ organizationId: owner.organizationId }, { $set: { linksRefusedAt: new Date(Date.now() - 2 * 60 * 60_000) } });
    expect(await offered()).toBe(true);
    cashfree.linksAllowed.value = true;

    const open = async () => (await api().post(`${pay}/cashfree-link`).expect(201)).body.data.url as string;
    const url = await open();
    // Pressed again: the same link, so the tenant cannot pay two of them.
    expect(await open()).toBe(url);
    const linkId = url.split('/').pop()!;
    expect(cashfree.links.get(linkId)?.body).toMatchObject({
      link_amount: 11_500,
      link_partial_payments: false,
      link_notify: { send_sms: false, send_email: false },
      link_meta: { upi_intent: true, payment_methods: 'upi', return_url: `${sent[0]!.link}?paid=1` },
    });

    cashfree.payLink(linkId, 'FAILED');
    const check = async () => (await api().post(`${pay}/cashfree-link/check`).expect(200)).body.data as GatewayOrderResultDTO;
    expect(await check()).toMatchObject({ status: 'active', receipt: null, lastAttempt: { status: 'FAILED' } });

    cashfree.payLink(linkId);
    const event = JSON.stringify({ type: 'PAYMENT_LINK_EVENT', data: { link_id: linkId, link_status: 'PAID', order: { order_id: 'CFPay_made_up' } } });
    await signedWebhook(owner.organizationId, event, 'not-the-secret').expect(401);
    expect(await Payment.countDocuments({ studentId: student })).toBe(0);
    await signedWebhook(owner.organizationId, event).expect(200);
    await signedWebhook(owner.organizationId, event).expect(200);
    expect(await check()).toMatchObject({ status: 'paid', receipt: { amount: 1_150_000, mode: 'cashfree' } });
    expect(await Payment.countDocuments({ studentId: student })).toBe(1);
    expect((await api().post(`${pay}/cashfree-link`).expect(400)).body.error.code).toBe('NOTHING_TO_PAY');
  });

  it('ignores webhooks for unknown organizations and orders', async () => {
    await api().post('/v1/webhooks/cashfree/not-an-id').set('Content-Type', 'application/json').send('{}').expect(404);
    const owner = await createOwner();
    const admin = await login(SUPER_ADMIN_PHONE);
    await api()
      .put(`/v1/platform/organizations/${owner.organizationId}/payment-gateway`)
      .set(bearer(admin.accessToken))
      .send({ environment: 'sandbox', appId: APP_ID, secretKey: SECRET })
      .expect(200);
    const body = JSON.stringify({ data: { order: { order_id: 'ATL-unknown' } }, type: 'PAYMENT_SUCCESS_WEBHOOK' });
    await signedWebhook(owner.organizationId, body).expect(200);
    // The dashboard's "Test" button: no order of ours, no signature we can check.
    const url = `/v1/webhooks/cashfree/${owner.organizationId}`;
    await api().post(url).set('Content-Type', 'application/json').send('{}').expect(200);
    await api().post(url).expect(200);
    await api().get(url).expect(200);
  });
  it('lets each hostel use its own Cashfree account, falling back to the business keys', async () => {
    const owner = await createOwner();
    const sun = await setupHostel(owner.token);
    const lake = await setupHostel(owner.token, { name: 'Lake View PG', code: 'LAKEPG' });
    const admit = async (h: typeof sun) => {
      const input = studentInput();
      const res = await api()
        .post(`/v1/hostels/${h.hostel.id}/admissions`)
        .set(bearer(owner.token))
        .send({ expectedCheckoutDate: '2099-12-31', student: input, bedId: h.rooms[0]!.beds[0]!.id, admissionDate: startOfMonth(todayISO()) })
        .expect(201);
      return { id: res.body.data.id as string, token: (await login(input.phone as string)).accessToken };
    };
    const sunStudent = await admit(sun);
    const lakeStudent = await admit(lake);
    const account = async (token: string) =>
      (await api().get('/v1/my/account').set(bearer(token)).expect(200)).body.data as StudentAccountDTO;

    const admin = await login(SUPER_ADMIN_PHONE);
    const base = `/v1/platform/organizations/${owner.organizationId}/payment-gateways`;
    // Only the super admin manages keys.
    await api().get(base).set(bearer(owner.token)).expect(403);

    // Lake View's own account only: Sunrise stays cash only.
    await api().put(`${base}/hostels/${lake.hostel.id}`).set(bearer(admin.accessToken)).send({ environment: 'sandbox', appId: APP_ID_2, secretKey: SECRET_2 }).expect(200);
    expect((await account(sunStudent.token)).onlinePayments).toBe(false);
    expect((await account(lakeStudent.token)).onlinePayments).toBe(true);
    await api().post('/v1/my/payments/orders').set(bearer(sunStudent.token)).send({}).expect(409);

    // Business keys cover every hostel without its own.
    await api().put(`${base}/business`).set(bearer(admin.accessToken)).send({ environment: 'sandbox', appId: APP_ID, secretKey: SECRET }).expect(200);
    const list = (await api().get(base).set(bearer(admin.accessToken)).expect(200)).body.data as PaymentGatewaysDTO;
    expect(list.business).toMatchObject({ configured: true, appId: APP_ID });
    expect(list.hostels.map((h) => [h.code, h.uses, h.own.appId])).toEqual([
      ['SUN', 'business', null],
      ['LAKEPG', 'own', APP_ID_2],
    ]);

    // Each student's order goes to their hostel's account.
    const sunOrder = (await api().post('/v1/my/payments/orders').set(bearer(sunStudent.token)).send({}).expect(201)).body.data as GatewayOrderDTO;
    const lakeOrder = (await api().post('/v1/my/payments/orders').set(bearer(lakeStudent.token)).send({}).expect(201)).body.data as GatewayOrderDTO;
    expect(cashfree.orders.get(sunOrder.orderId)?.appId).toBe(APP_ID);
    expect(cashfree.orders.get(lakeOrder.orderId)?.appId).toBe(APP_ID_2);

    // Lake View's webhook must be signed with Lake View's secret.
    const paid = cashfree.pay(lakeOrder.orderId);
    const body = JSON.stringify({
      data: { order: { order_id: lakeOrder.orderId }, payment: { cf_payment_id: paid.cf_payment_id, payment_status: 'SUCCESS' } },
      type: 'PAYMENT_SUCCESS_WEBHOOK',
    });
    await signedWebhook(owner.organizationId, body, SECRET).expect(401);
    await signedWebhook(owner.organizationId, body, SECRET_2).expect(200);
    const lakeResult = (await api().post(`/v1/my/payments/orders/${lakeOrder.orderId}/verify`).set(bearer(lakeStudent.token)).expect(200))
      .body.data as GatewayOrderResultDTO;
    expect(lakeResult.status).toBe('paid');

    // Sunrise's order is checked with the business keys.
    cashfree.pay(sunOrder.orderId);
    const sunResult = (await api().post(`/v1/my/payments/orders/${sunOrder.orderId}/verify`).set(bearer(sunStudent.token)).expect(200))
      .body.data as GatewayOrderResultDTO;
    expect(sunResult.status).toBe('paid');

    // Removing the business keys leaves Lake View online and Sunrise cash only.
    await api().delete(`${base}/business`).set(bearer(admin.accessToken)).expect(204);
    expect((await account(sunStudent.token)).onlinePayments).toBe(false);
    expect((await account(lakeStudent.token)).onlinePayments).toBe(true);
    // A hostel of another business is refused.
    const other = await createOwner();
    const otherHostel = await setupHostel(other.token);
    await api().put(`${base}/hostels/${otherHostel.hostel.id}`).set(bearer(admin.accessToken)).send({ environment: 'sandbox', appId: APP_ID, secretKey: SECRET }).expect(404);
  });
});
