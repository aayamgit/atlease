import { todayISO, type GatewayOrderDTO, type GatewayOrderResultDTO, type StudentAccountDTO } from '@atlease/shared';
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startOfMonth } from '../src/lib/dates';
import { Payment } from '../src/models/finance';
import { api, bearer, createOwner, login, setupHostel, studentInput, SUPER_ADMIN_PHONE } from './helpers';

const APP_ID = 'TEST_APP_ID_123';
const SECRET = 'cfsk_ma_test_secret_key_9876';

/** A stand-in for Cashfree's PG API, answering the calls our client makes. */
function fakeCashfree() {
  const orders = new Map<string, { order: Record<string, unknown>; payments: Array<Record<string, unknown>> }>();
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  const fetchImpl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (!url.hostname.endsWith('cashfree.com')) throw new Error(`Unexpected request to ${url.href}`);
    const headers = new Headers(init?.headers);
    if (headers.get('x-api-version') === null) return json(400, { message: 'x-api-version missing' });
    if (headers.get('x-client-id') !== APP_ID || headers.get('x-client-secret') !== SECRET) {
      return json(401, { code: 'authentication_error', message: 'authentication Failed' });
    }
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
      orders.set(String(body.order_id), { order, payments: [] });
      return json(200, order);
    }
    const paymentsMatch = /^\/orders\/([^/]+)\/payments$/.exec(path);
    if (paymentsMatch) {
      const entry = orders.get(decodeURIComponent(paymentsMatch[1]!));
      return entry ? json(200, entry.payments) : json(404, { code: 'order_not_found', message: 'order not found' });
    }
    const orderMatch = /^\/orders\/([^/]+)$/.exec(path);
    if (orderMatch) {
      const entry = orders.get(decodeURIComponent(orderMatch[1]!));
      return entry ? json(200, entry.order) : json(404, { code: 'order_not_found', message: 'order not found' });
    }
    return json(404, { message: 'not found' });
  };

  /** The student completes (or fails) payment on Cashfree's page. */
  const pay = (orderId: string, status: 'SUCCESS' | 'FAILED' = 'SUCCESS') => {
    const entry = orders.get(orderId);
    if (!entry) throw new Error(`no order ${orderId}`);
    const payment = {
      cf_payment_id: `${5_114_910_000 + entry.payments.length}`,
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

  return { fetchImpl, orders, pay };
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
      .send({ student: input, bedId: rooms[0]!.beds[0]!.id, admissionDate: startOfMonth(todayISO()) })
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
  });
});
