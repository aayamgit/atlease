import {
  normalizePhone,
  todayISO,
  type GatewayConfigDTO,
  type GatewayConfigInput,
  type GatewayOrderDTO,
  type GatewayOrderResultDTO,
  type PaymentGatewaysDTO,
} from '@atlease/shared';
import { Types } from 'mongoose';
import { env } from '../../config/env';
import { decryptField, encryptField } from '../../lib/crypto';
import { withTransaction } from '../../lib/db';
import { AppError, badRequest, conflict, notFound } from '../../lib/errors';
import { idOf, isDuplicateKeyError, isObjectIdString } from '../../lib/ids';
import { logger } from '../../lib/logger';
import { GatewayConfig, GatewayOrder, Invoice, Payment, type GatewayOrderDoc } from '../../models/finance';
import { Hostel } from '../../models/property';
import { Student } from '../../models/residents';
import { allocate } from '../billing/ledger';
import { assignMemberCode } from '../members/member-codes';
import { nextDocumentNumber } from '../billing/numbering';
import { getReceiptDTO } from '../billing/queries';
import { afterPayment } from '../billing/receipt-notify';
import {
  CashfreeError,
  checkCashfreeCredentials,
  createCashfreeLink,
  createCashfreeOrder,
  getCashfreeLinkPayments,
  getCashfreeOrder,
  getCashfreeOrderPayments,
  verifyCashfreeSignature,
  type CashfreeCredentials,
  type CashfreePayment,
} from './cashfree.client';

const ORDER_LIFETIME_MS = 60 * 60_000;

/** Where Cashfree should send payment updates. Cashfree only calls https addresses. */
export function webhookUrlFor(organizationId: string): string | null {
  const base = env.PUBLIC_API_URL?.replace(/\/$/, '');
  return base?.startsWith('https://') ? `${base}/v1/webhooks/cashfree/${organizationId}` : null;
}

type KeysScope = string | Types.ObjectId | null | undefined;
const scopeOf = (hostelId: KeysScope) => (hostelId ? new Types.ObjectId(String(hostelId)) : null);

/** The keys saved for exactly this scope: one hostel, or the whole business (null). */
async function keysFor(organizationId: string, hostelId: KeysScope) {
  return GatewayConfig.findOne({ organizationId, hostelId: scopeOf(hostelId) }).select('+secretEnc').lean();
}

const toCredentials = (config: NonNullable<Awaited<ReturnType<typeof keysFor>>>): CashfreeCredentials => ({
  environment: config.environment,
  appId: config.appId,
  secretKey: decryptField(config.secretEnc),
});

/**
 * The keys a hostel's payments use: its own if it has them, else the business's. Also says which
 * scope they came from, so later checks on the same order use the same keys.
 */
async function resolveKeys(organizationId: string, hostelId: KeysScope) {
  const own = hostelId ? await keysFor(organizationId, hostelId) : null;
  const config = own ?? (await keysFor(organizationId, null));
  return config
    ? { creds: toCredentials(config), keysHostelId: own ? scopeOf(hostelId) : null, configId: config._id, linksRefusedAt: config.linksRefusedAt ?? null }
    : null;
}

/** How long a refusal counts before a tenant's page offers the link again, in case Cashfree has allowed it. */
const LINKS_REFUSED_MS = 60 * 60_000;

/** Whether tenants' pages should offer paying on a Cashfree link for this hostel. */
export async function payLinksWork(organizationId: string, hostelId: string): Promise<boolean> {
  const keys = await resolveKeys(organizationId, hostelId);
  return Boolean(keys) && Date.now() - (keys?.linksRefusedAt?.getTime() ?? 0) > LINKS_REFUSED_MS;
}

/** The old single-key-per-business unique index stops a hostel from having its own keys. */
export async function syncGatewayIndexes(): Promise<void> {
  try {
    await GatewayConfig.syncIndexes();
  } catch (err) {
    logger.error({ err }, 'Could not update payment gateway indexes');
  }
}

export async function getGatewayConfig(organizationId: string, hostelId: KeysScope = null): Promise<GatewayConfigDTO> {
  const config = await GatewayConfig.findOne({ organizationId, hostelId: scopeOf(hostelId) }).lean();
  return {
    provider: 'cashfree',
    configured: Boolean(config),
    environment: config?.environment ?? null,
    appId: config?.appId ?? null,
    secretLast4: config?.secretLast4 ?? null,
    webhookUrl: webhookUrlFor(organizationId),
    updatedAt: config?.updatedAt.toISOString() ?? null,
  };
}

/** The business's keys and each active hostel's own keys, for the admin panel. */
export async function listGatewayConfigs(organizationId: string): Promise<PaymentGatewaysDTO> {
  const hostels = await Hostel.find({ organizationId, status: 'active' }).select('name code').sort({ createdAt: 1 }).lean();
  const [business, ...own] = await Promise.all([
    getGatewayConfig(organizationId, null),
    ...hostels.map((h) => getGatewayConfig(organizationId, h._id)),
  ]);
  return {
    business: business!,
    hostels: hostels.map((h, i) => ({
      hostelId: idOf(h._id),
      name: h.name,
      code: h.code,
      own: own[i]!,
      uses: own[i]!.configured ? 'own' : business!.configured ? 'business' : 'none',
    })),
  };
}

/**
 * Saves Cashfree keys for the whole business (hostelId null) or one hostel, after checking that
 * Cashfree accepts them.
 */
export async function saveGatewayConfig(
  organizationId: string,
  actorUserId: string,
  input: GatewayConfigInput,
  hostelId: KeysScope = null,
): Promise<GatewayConfigDTO> {
  if (hostelId && !(await Hostel.exists({ _id: hostelId, organizationId }))) throw notFound('Hostel');
  const valid = await checkCashfreeCredentials({ environment: input.environment, appId: input.appId, secretKey: input.secretKey });
  if (!valid) {
    throw badRequest(
      `Cashfree did not accept this App ID and Secret Key for ${input.environment}. Check the keys and the environment.`,
      'GATEWAY_CREDENTIALS_INVALID',
    );
  }
  await GatewayConfig.findOneAndUpdate(
    { organizationId, hostelId: scopeOf(hostelId) },
    {
      $set: {
        provider: 'cashfree',
        environment: input.environment,
        appId: input.appId,
        secretEnc: encryptField(input.secretKey),
        secretLast4: input.secretKey.slice(-4),
        updatedBy: actorUserId,
      },
      $unset: { linksRefusedAt: 1 },
    },
    { upsert: true },
  );
  return getGatewayConfig(organizationId, hostelId);
}

export async function removeGatewayConfig(organizationId: string, hostelId: KeysScope = null): Promise<void> {
  await GatewayConfig.deleteOne({ organizationId, hostelId: scopeOf(hostelId) });
}

/** Cashfree wants a 10-digit Indian number. */
const cashfreePhone = (e164: string) => (e164.startsWith('+91') ? e164.slice(3) : e164.replace(/\D/g, '').slice(-10));

/** Who pays, how much, and with whose keys: shared by app orders and payment links. */
async function payableFor(organizationId: string, studentId: string, invoiceIds?: string[]) {
  const student = await Student.findOne({ _id: studentId, organizationId }).select('name phone email hostelId').lean();
  if (!student?.hostelId) throw notFound('Student');
  const keys = await resolveKeys(organizationId, student.hostelId);
  if (!keys) throw conflict('This hostel does not accept online payments yet', 'PAYMENTS_NOT_CONFIGURED');
  const open = await Invoice.find({
    organizationId,
    studentId,
    status: 'open',
    balance: { $gt: 0 },
    ...(invoiceIds ? { _id: { $in: invoiceIds } } : {}),
  })
    .sort({ dueDate: 1 })
    .select('balance')
    .lean();
  const amount = open.reduce((sum, i) => sum + i.balance, 0);
  if (amount < 100) throw badRequest('There is nothing to pay right now', 'NOTHING_TO_PAY');
  return { student, hostelId: student.hostelId, keys, open, amount, phone: cashfreePhone(normalizePhone(student.phone) ?? student.phone) };
}

/** Time left on a link for it to be worth opening again. */
const LINK_REUSE_MS = 10 * 60_000;

/**
 * A payment page on Cashfree's site for everything the student owes. The same link is given again
 * while it is fresh, so a student who presses Pay twice does not get two links to pay.
 */
export async function createStudentPayLink(
  organizationId: string,
  studentId: string,
  actorUserId: string,
  returnUrl: string,
): Promise<{ url: string }> {
  const { student, hostelId, keys, open, amount, phone } = await payableFor(organizationId, studentId);
  const last = await GatewayOrder.findOne({ organizationId, studentId, linkUrl: { $exists: true } }).sort({ createdAt: -1 });
  if (last?.linkUrl && last.status === 'active') {
    const result = await checkLatestPayLink(organizationId, studentId);
    if (result?.status === 'paid') throw conflict('Your payment has already been received', 'ALREADY_PAID');
    const same = last.amount === amount && last.invoiceIds.map(idOf).join() === open.map((i) => idOf(i._id)).join();
    if (same && (last.expiresAt?.getTime() ?? 0) > Date.now() + LINK_REUSE_MS) return { url: last.linkUrl };
  }

  const linkId = `ATL-${new Types.ObjectId().toHexString()}`;
  const notifyUrl = webhookUrlFor(organizationId);
  const expiresAt = new Date(Date.now() + ORDER_LIFETIME_MS);
  let url: string | undefined;
  try {
    const link = await createCashfreeLink(keys.creds, {
      link_id: linkId,
      link_amount: amount / 100,
      link_currency: 'INR',
      link_purpose: 'Hostel fees',
      customer_details: { customer_phone: phone, ...(student.name.length >= 3 ? { customer_name: student.name.slice(0, 100) } : {}) },
      link_partial_payments: false,
      link_expiry_time: expiresAt.toISOString(),
      link_notify: { send_sms: false, send_email: false },
      link_meta: { upi_intent: true, payment_methods: 'upi', return_url: returnUrl, ...(notifyUrl ? { notify_url: notifyUrl } : {}) },
    });
    url = link.link_url;
  } catch (err) {
    if (!(err instanceof CashfreeError)) throw err;
    logger.error({ err, organizationId, status: err.status, code: err.code }, 'Cashfree refused a payment link');
    if (/not (enabled|approved)/i.test(err.message)) {
      await GatewayConfig.updateOne({ _id: keys.configId }, { $set: { linksRefusedAt: new Date() } });
      throw conflict('Online payment is not ready yet. Please pay another way.', 'PAY_LINKS_OFF');
    }
    // Not a 5xx: DigitalOcean swaps those for its own page, and the reason would be lost.
    throw new AppError(409, 'GATEWAY_REFUSED', `Cashfree could not open the payment: ${err.message}`);
  }
  if (!url) throw new Error('Cashfree did not return a payment link');
  await GatewayOrder.create({
    organizationId,
    hostelId,
    studentId,
    environment: keys.creds.environment,
    keysHostelId: keys.keysHostelId,
    orderId: linkId,
    linkUrl: url,
    amount,
    invoiceIds: open.map((i) => i._id),
    expiresAt,
    createdBy: actorUserId,
  });
  return { url };
}

/** Asks Cashfree about the student's newest payment link; null when there is none to ask about. */
export async function checkLatestPayLink(organizationId: string, studentId: string): Promise<GatewayOrderResultDTO | null> {
  const order = await GatewayOrder.findOne({
    organizationId,
    studentId,
    linkUrl: { $exists: true },
    createdAt: { $gt: new Date(Date.now() - 24 * 60 * 60_000) },
  }).sort({ createdAt: -1 });
  return order ? verifyStudentOrder(organizationId, studentId, order.orderId) : null;
}

/** Creates a Cashfree order for a student's unpaid invoices (all of them, or the ones chosen). */
export async function createStudentOrder(
  organizationId: string,
  studentId: string,
  actorUserId: string,
  invoiceIds: string[] | undefined,
): Promise<GatewayOrderDTO> {
  const { student, hostelId, keys, open, amount, phone } = await payableFor(organizationId, studentId, invoiceIds);
  const { creds } = keys;

  const orderId = `ATL-${new Types.ObjectId().toHexString()}`;
  const notifyUrl = webhookUrlFor(organizationId);
  const cfOrder = await createCashfreeOrder(creds, {
    order_id: orderId,
    order_amount: amount / 100,
    order_currency: 'INR',
    customer_details: {
      customer_id: idOf(student._id),
      customer_phone: phone,
      ...(student.name.length >= 3 ? { customer_name: student.name.slice(0, 100) } : {}),
      ...(student.email ? { customer_email: student.email } : {}),
    },
    // UPI only: the checkout opens straight on the phone's UPI apps.
    order_meta: { payment_methods: 'upi', ...(notifyUrl ? { notify_url: notifyUrl } : {}) },
    order_note: 'Hostel fees',
    order_tags: { organizationId, studentId },
    order_expiry_time: new Date(Date.now() + ORDER_LIFETIME_MS).toISOString(),
  });
  if (!cfOrder.payment_session_id) throw new Error('Cashfree did not return a payment session');

  await GatewayOrder.create({
    organizationId,
    hostelId,
    studentId,
    environment: creds.environment,
    keysHostelId: keys.keysHostelId,
    orderId,
    cfOrderId: String(cfOrder.cf_order_id),
    paymentSessionId: cfOrder.payment_session_id,
    amount,
    invoiceIds: open.map((i) => i._id),
    expiresAt: new Date(Date.now() + ORDER_LIFETIME_MS),
    createdBy: actorUserId,
  });
  return {
    orderId,
    paymentSessionId: cfOrder.payment_session_id,
    environment: creds.environment,
    amount,
    invoiceIds: open.map((i) => idOf(i._id)),
  };
}

/** Turns a confirmed Cashfree payment into a receipt, exactly once per Cashfree payment id. */
async function recordGatewayPayment(order: GatewayOrderDoc, cfPayment: CashfreePayment): Promise<string> {
  const cfPaymentId = String(cfPayment.cf_payment_id);
  const amount = Math.round(cfPayment.payment_amount * 100);
  if (amount !== order.amount) {
    logger.warn({ orderId: order.orderId, expected: order.amount, paid: amount }, 'Cashfree payment amount differs from the order');
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const existing = await Payment.findOne({ 'gateway.cfPaymentId': cfPaymentId }).select('_id').lean();
    if (existing) return idOf(existing._id);
    try {
      const paymentId = await withTransaction(async (session) => {
        const student = await Student.findById(order.studentId).select('currentStayId').session(session).lean();
        const paidAt = cfPayment.payment_completion_time ?? cfPayment.payment_time;
        const payment = new Payment({
          organizationId: order.organizationId,
          hostelId: order.hostelId,
          studentId: order.studentId,
          stayId: student?.currentStayId ?? undefined,
          receiptNumber: await nextDocumentNumber(order.organizationId, 'RCPT', todayISO(), session),
          amount,
          mode: 'cashfree',
          reference: cfPaymentId,
          paidAt: paidAt ? new Date(paidAt) : new Date(),
          unallocated: amount,
          gateway: {
            provider: 'cashfree',
            orderId: order.orderId,
            cfPaymentId,
            paymentGroup: cfPayment.payment_group,
            bankReference: cfPayment.bank_reference,
          },
        });
        // The invoices the student chose are paid first; anything extra becomes advance.
        await allocate(payment, order.invoiceIds.map((id) => idOf(id)), session);
        await payment.save({ session });
        await assignMemberCode(order.studentId, order.hostelId, session);
        return idOf(payment._id);
      });
      // Recorded just now (not by the racing webhook or check): send "payment received".
      afterPayment(paymentId);
      return paymentId;
    } catch (err) {
      // The webhook and the app's check raced: the other one recorded it. Look again.
      if (!isDuplicateKeyError(err)) throw err;
    }
  }
  throw new Error(`Could not record Cashfree payment ${cfPaymentId}`);
}

/**
 * Asks Cashfree for the order's payments and records a successful one. This server-side check
 * is what confirms a payment; neither the app's callback nor a webhook alone is trusted.
 */
export async function syncGatewayOrder(order: GatewayOrderDoc, creds: CashfreeCredentials): Promise<GatewayOrderResultDTO> {
  const payments = await (order.linkUrl ? getCashfreeLinkPayments : getCashfreeOrderPayments)(creds, order.orderId);
  order.set(
    'attempts',
    payments.slice(0, 10).map((p) => ({
      cfPaymentId: String(p.cf_payment_id),
      status: p.payment_status,
      amount: Math.round(p.payment_amount * 100),
      message: p.payment_message,
      at: p.payment_time ? new Date(p.payment_time) : undefined,
    })),
  );

  const success = payments.find((p) => p.payment_status === 'SUCCESS');
  if (success) {
    const paymentId = await recordGatewayPayment(order, success);
    order.status = 'paid';
    order.paymentId = new Types.ObjectId(paymentId);
  } else if (order.status === 'active' && order.expiresAt && order.expiresAt.getTime() < Date.now()) {
    if (order.linkUrl) order.status = 'expired';
    else {
      const cfOrder = await getCashfreeOrder(creds, order.orderId);
      if (cfOrder.order_status === 'EXPIRED' || cfOrder.order_status === 'TERMINATED') order.status = 'expired';
    }
  }
  await order.save();

  const last = payments[0];
  return {
    orderId: order.orderId,
    status: order.status,
    receipt: order.paymentId ? await getReceiptDTO(idOf(order.organizationId), idOf(order.paymentId)) : null,
    lastAttempt: last ? { status: last.payment_status, message: last.payment_message ?? null } : null,
  };
}

/** Called by the app after the Cashfree checkout closes. */
export async function verifyStudentOrder(organizationId: string, studentId: string, orderId: string): Promise<GatewayOrderResultDTO> {
  const order = await GatewayOrder.findOne({ orderId, organizationId, studentId });
  if (!order) throw notFound('Payment');
  const config = await keysFor(organizationId, order.keysHostelId);
  if (!config) throw conflict('This hostel does not accept online payments yet', 'PAYMENTS_NOT_CONFIGURED');
  return syncGatewayOrder(order, toCredentials(config));
}

/**
 * Cashfree webhook for one organization. Returns the HTTP status to answer with:
 * 401 for a bad signature (Cashfree will retry), 200 once handled or deliberately ignored.
 * The business and each hostel can use different Cashfree accounts, so the order named in the
 * body decides whose secret the signature is checked with.
 * A body that names no order of ours (the dashboard's "Test" button) is answered 200 without a
 * signature check: nothing is read or changed for it, and Cashfree wants a 200 to verify the URL.
 */
export async function handleCashfreeWebhook(
  organizationId: string,
  rawBody: string,
  headers: { signature?: string | undefined; timestamp?: string | undefined },
): Promise<number> {
  if (!isObjectIdString(organizationId)) return 404;
  if (!(await GatewayConfig.exists({ organizationId }))) return 404;

  let orderId: unknown;
  try {
    const data = (JSON.parse(rawBody) as { data?: { link_id?: unknown; order?: { order_id?: unknown } } }).data;
    // A payment link's own event names the link; its order has an id Cashfree made up.
    orderId = data?.link_id ?? data?.order?.order_id;
  } catch {
    return 200;
  }
  const order = typeof orderId === 'string' ? await GatewayOrder.findOne({ orderId, organizationId }) : null;
  if (!order) return 200;
  const config = await keysFor(organizationId, order.keysHostelId ?? null);
  if (!config) return 200;
  const creds = toCredentials(config);
  if (!headers.signature || !headers.timestamp || !verifyCashfreeSignature(creds.secretKey, headers.timestamp, rawBody, headers.signature)) {
    return 401;
  }
  await syncGatewayOrder(order, creds);
  return 200;
}
