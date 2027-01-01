import { cashConfirmSchema, cashRequestSchema } from '@atlease/shared';
import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { env } from '../../config/env';
import { parse } from '../../lib/validate';
import { checkPageLink, confirmPageCash, createPageLink, createPageOrder, getPaymentPage, requestPageCash, verifyPageOrder } from '../billing/payment-page';
import { upiClaimPageRouter } from '../upi/upi.routes';
import { payLinkUrl, resolvePayLink } from './reminders.service';

const limiter = (limit: number, windowMinutes: number) =>
  rateLimit({
    windowMs: windowMinutes * 60_000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => ipKeyGenerator(req.clientIp ?? req.ip ?? 'unknown'),
    skip: () => env.NODE_ENV === 'test',
    message: { error: { code: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Please wait and try again.' } },
  });

/** /v1/public/pay/:token, no login: the tenant's payment page from a rent reminder. */
export const publicPayRouter = Router();

publicPayRouter.get('/:token', limiter(60, 15), async (req, res) => {
  res.json({ data: await getPaymentPage(await resolvePayLink(String(req.params.token))) });
});

publicPayRouter.post('/:token/orders', limiter(10, 15), async (req, res) => {
  res.status(201).json({ data: await createPageOrder(await resolvePayLink(String(req.params.token))) });
});

publicPayRouter.post('/:token/orders/:orderId/verify', limiter(30, 15), async (req, res) => {
  res.json({ data: await verifyPageOrder(await resolvePayLink(String(req.params.token)), String(req.params.orderId)) });
});

/** Pay on Cashfree's own page, and what became of it. */
publicPayRouter.post('/:token/cashfree-link', limiter(10, 15), async (req, res) => {
  const token = String(req.params.token);
  res.status(201).json({ data: await createPageLink(await resolvePayLink(token), `${payLinkUrl(token)}?paid=1`) });
});

publicPayRouter.post('/:token/cashfree-link/check', limiter(60, 15), async (req, res) => {
  res.json({ data: await checkPageLink(await resolvePayLink(String(req.params.token))) });
});

/** Paid straight to the hostel's UPI ID. */
publicPayRouter.use('/:token/upi', upiClaimPageRouter(resolvePayLink));

publicPayRouter.post('/:token/cash-request', limiter(10, 15), async (req, res) => {
  const input = parse(cashRequestSchema, req.body);
  res.status(201).json({ data: await requestPageCash(await resolvePayLink(String(req.params.token)), input, req.clientIp) });
});

publicPayRouter.post('/:token/cash-confirm', limiter(20, 15), async (req, res) => {
  const input = parse(cashConfirmSchema, req.body);
  res.status(201).json({ data: await confirmPageCash(await resolvePayLink(String(req.params.token)), input) });
});
