/**
 * Minimal Cashfree Payment Gateway client (PG API, https://www.cashfree.com/docs/api-reference/payments).
 * Every call uses the hostel owner's own App ID and Secret Key.
 */
import type { GatewayEnvironment } from '@atlease/shared';
import { createHmac, randomUUID } from 'node:crypto';
import { safeEqual } from '../../lib/crypto';

export const CASHFREE_API_VERSION = '2025-01-01';

const BASE_URLS: Record<GatewayEnvironment, string> = {
  sandbox: 'https://sandbox.cashfree.com/pg',
  production: 'https://api.cashfree.com/pg',
};

export interface CashfreeCredentials {
  environment: GatewayEnvironment;
  appId: string;
  secretKey: string;
}

export type CashfreeOrderStatus = 'ACTIVE' | 'PAID' | 'EXPIRED' | 'TERMINATED' | 'TERMINATION_REQUESTED';
export type CashfreePaymentStatus = 'SUCCESS' | 'NOT_ATTEMPTED' | 'FAILED' | 'USER_DROPPED' | 'VOID' | 'CANCELLED' | 'PENDING';

export interface CashfreeOrder {
  cf_order_id: string | number;
  order_id: string;
  order_amount: number;
  order_status: CashfreeOrderStatus;
  payment_session_id?: string;
  order_expiry_time?: string;
}

export interface CashfreePayment {
  cf_payment_id: string | number;
  order_id?: string;
  payment_status: CashfreePaymentStatus;
  payment_amount: number;
  payment_time?: string;
  payment_completion_time?: string;
  payment_message?: string;
  payment_group?: string;
  bank_reference?: string;
}

export interface CreateCashfreeOrder {
  order_id: string;
  order_amount: number;
  order_currency: 'INR';
  customer_details: {
    customer_id: string;
    customer_phone: string;
    customer_name?: string;
    customer_email?: string;
  };
  order_meta?: { payment_methods?: string; notify_url?: string; return_url?: string };
  order_note?: string;
  order_tags?: Record<string, string>;
  order_expiry_time?: string;
}

/** A payment page on Cashfree's own site, so the business needs no approved website. */
export interface CreateCashfreeLink {
  /** At most 50 characters. */
  link_id: string;
  link_amount: number;
  link_currency: 'INR';
  link_purpose: string;
  customer_details: { customer_phone: string; customer_name?: string };
  link_partial_payments: boolean;
  link_expiry_time: string;
  link_notify: { send_sms: boolean; send_email: boolean };
  /** `upi_intent` opens the phone's UPI apps straight from the link. A boolean, whatever their docs say. */
  link_meta: { upi_intent: boolean; payment_methods: string; return_url: string; notify_url?: string };
}

export interface CashfreeLink {
  link_id: string;
  link_status: string;
  link_url?: string;
}

export class CashfreeError extends Error {
  readonly status: number;
  readonly code: string | undefined;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'CashfreeError';
    this.status = status;
    this.code = code;
  }
}

async function request<T>(creds: CashfreeCredentials, method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE_URLS[creds.environment]}${path}`, {
      method,
      headers: {
        'x-client-id': creds.appId,
        'x-client-secret': creds.secretKey,
        'x-api-version': CASHFREE_API_VERSION,
        Accept: 'application/json',
        ...(body !== undefined
          ? { 'Content-Type': 'application/json', 'x-idempotency-key': randomUUID() }
          : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new CashfreeError(502, `Cashfree could not be reached: ${(err as Error).message}`);
  }
  const json = (await res.json().catch(() => null)) as { message?: string; code?: string } | null;
  if (!res.ok) throw new CashfreeError(res.status, json?.message ?? `Cashfree returned ${res.status}`, json?.code);
  return json as T;
}

export function createCashfreeOrder(creds: CashfreeCredentials, order: CreateCashfreeOrder): Promise<CashfreeOrder> {
  return request<CashfreeOrder>(creds, 'POST', '/orders', order);
}

export function getCashfreeOrder(creds: CashfreeCredentials, orderId: string): Promise<CashfreeOrder> {
  return request<CashfreeOrder>(creds, 'GET', `/orders/${encodeURIComponent(orderId)}`);
}

export function getCashfreeOrderPayments(creds: CashfreeCredentials, orderId: string): Promise<CashfreePayment[]> {
  return request<CashfreePayment[]>(creds, 'GET', `/orders/${encodeURIComponent(orderId)}/payments`);
}

export function createCashfreeLink(creds: CashfreeCredentials, link: CreateCashfreeLink): Promise<CashfreeLink> {
  return request<CashfreeLink>(creds, 'POST', '/links', link);
}

/** Every payment tried through a link: Cashfree makes a new order each time someone pays on it. */
export async function getCashfreeLinkPayments(creds: CashfreeCredentials, linkId: string): Promise<CashfreePayment[]> {
  const orders = await request<Array<{ order_id: string }>>(creds, 'GET', `/links/${encodeURIComponent(linkId)}/orders?status=ALL`);
  return (await Promise.all(orders.map((o) => getCashfreeOrderPayments(creds, o.order_id)))).flat();
}

/**
 * Checks an App ID / Secret Key pair by asking for an order that cannot exist:
 * valid keys get "not found", wrong keys get an authentication error.
 */
export async function checkCashfreeCredentials(creds: CashfreeCredentials): Promise<boolean> {
  try {
    await getCashfreeOrder(creds, `atlease-key-check-${randomUUID()}`);
    return true;
  } catch (err) {
    if (err instanceof CashfreeError && err.status === 404) return true;
    if (err instanceof CashfreeError && (err.status === 401 || err.status === 403)) return false;
    throw err;
  }
}

/**
 * Webhook signature: Base64(HMAC-SHA256(secretKey, timestamp + rawBody)), sent in
 * x-webhook-signature with the timestamp in x-webhook-timestamp. Cashfree's code samples join the
 * two directly while its pseudocode puts a "." between them, so both are accepted. Either form
 * needs the secret key, so accepting both does not weaken the check.
 */
export function verifyCashfreeSignature(secretKey: string, timestamp: string, rawBody: string, signature: string): boolean {
  const sign = (payload: string) => createHmac('sha256', secretKey).update(payload).digest('base64');
  return safeEqual(sign(`${timestamp}${rawBody}`), signature) || safeEqual(sign(`${timestamp}.${rawBody}`), signature);
}
