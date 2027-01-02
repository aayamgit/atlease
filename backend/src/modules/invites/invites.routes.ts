import {
  cashConfirmSchema,
  cashRequestSchema,
  createInviteSchema,
  sendInviteWhatsAppSchema,
  DOCUMENT_CONTENT_TYPES,
  documentKindQuerySchema,
  MAX_PHOTO_BYTES,
  submitInviteSchema,
  updateInviteSchema,
} from '@atlease/shared';
import express, { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { env } from '../../config/env';
import { audit } from '../../lib/audit';
import { getAuth, getMembership } from '../../lib/auth-context';
import { idParam } from '../../lib/ids';
import { parse } from '../../lib/validate';
import { requirePermission } from '../../middleware/auth';
import { getHostel } from '../../middleware/hostel-scope';
import {
  cancelInvite,
  createInvite,
  getPublicInvite,
  listInvites,
  resendInvite,
  sendInviteOnWhatsApp,
  sendInviteOtp,
  inviteUrl,
  submitInvite,
  updateInvite,
  uploadInviteDocument,
} from './invites.service';
import { confirmInviteCash, createInviteOrder, getInvitePayment, requestInviteCash, submittedInvite, verifyInviteOrder } from './invite-payment';
import { checkPageLink, createPageLink } from '../billing/payment-page';
import { upiClaimPageRouter } from '../upi/upi.routes';

/** Mounted at /v1/hostels/:hostelId/invites behind loadHostel. */
export const hostelInvitesRouter = Router({ mergeParams: true });

hostelInvitesRouter.post('/', requirePermission('student.manage'), async (req, res) => {
  const input = parse(createInviteSchema, req.body);
  const invite = await createInvite(getMembership(req), getAuth(req).userId, getHostel(res), input);
  await audit(req, { action: 'invite.create', entityType: 'AdmissionInvite', entityId: invite.id, meta: { bedId: input.bedId } });
  res.status(201).json({ data: invite });
});

/** Sends a link made just now on WhatsApp (approved template with a button to the form). */
hostelInvitesRouter.post('/:inviteId/whatsapp', requirePermission('student.manage'), async (req, res) => {
  const inviteId = idParam(req.params.inviteId, 'Admission link');
  const { token } = parse(sendInviteWhatsAppSchema, req.body);
  const result = await sendInviteOnWhatsApp(getHostel(res), inviteId, token);
  await audit(req, { action: 'invite.whatsapp', entityType: 'AdmissionInvite', entityId: inviteId });
  res.json({ data: result });
});

hostelInvitesRouter.get('/', requirePermission('student.read'), async (_req, res) => {
  res.json({ data: await listInvites(getHostel(res)) });
});

/** Corrects the name, number or dates. A new number gets a new link on WhatsApp. */
hostelInvitesRouter.patch('/:inviteId', requirePermission('invite.manage'), async (req, res) => {
  const inviteId = idParam(req.params.inviteId, 'Admission link');
  const result = await updateInvite(getHostel(res), inviteId, parse(updateInviteSchema, req.body));
  await audit(req, { action: 'invite.update', entityType: 'AdmissionInvite', entityId: inviteId, meta: { newLink: result.fresh !== null } });
  res.json({ data: result });
});

/** Sends a new link to the same number; the old one stops working. */
hostelInvitesRouter.post('/:inviteId/resend', requirePermission('invite.manage'), async (req, res) => {
  const inviteId = idParam(req.params.inviteId, 'Admission link');
  const result = await resendInvite(getHostel(res), inviteId);
  await audit(req, { action: 'invite.resend', entityType: 'AdmissionInvite', entityId: inviteId });
  res.json({ data: result });
});

hostelInvitesRouter.delete('/:inviteId', requirePermission('invite.manage'), async (req, res) => {
  const inviteId = idParam(req.params.inviteId, 'Admission link');
  await cancelInvite(getHostel(res), inviteId);
  await audit(req, { action: 'invite.cancel', entityType: 'AdmissionInvite', entityId: inviteId });
  res.status(204).end();
});

/* ------------------- /v1/public/invites/:token (no login) ------------------ */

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

export const publicInvitesRouter = Router();

publicInvitesRouter.get('/:token', limiter(60, 15), async (req, res) => {
  res.json({ data: await getPublicInvite(String(req.params.token)) });
});

publicInvitesRouter.post('/:token/otp', limiter(10, 15), async (req, res) => {
  res.json({ data: await sendInviteOtp(String(req.params.token), req.clientIp) });
});

/** One photo or PDF (raw body, up to 5 MB) with `?kind=student_photo|guardian_photo|...`. */
publicInvitesRouter.post(
  '/:token/documents',
  limiter(40, 15),
  express.raw({ type: [...DOCUMENT_CONTENT_TYPES], limit: MAX_PHOTO_BYTES }),
  async (req, res) => {
    const { kind } = parse(documentKindQuerySchema, req.query);
    res.status(201).json({ data: { documents: await uploadInviteDocument(String(req.params.token), kind, req.body) } });
  },
);

publicInvitesRouter.post('/:token/submit', limiter(20, 15), async (req, res) => {
  const input = parse(submitInviteSchema, req.body);
  res.status(201).json({ data: await submitInvite(String(req.params.token), input) });
});

/** Pay on Cashfree's own page, and what became of it. */
publicInvitesRouter.post('/:token/payment/cashfree-link', limiter(10, 15), async (req, res) => {
  const token = String(req.params.token);
  res.status(201).json({ data: await createPageLink(await submittedInvite(token), `${inviteUrl(token)}?paid=1`) });
});

publicInvitesRouter.post('/:token/payment/cashfree-link/check', limiter(60, 15), async (req, res) => {
  res.json({ data: await checkPageLink(await submittedInvite(String(req.params.token))) });
});

/** Paid straight to the hostel's UPI ID. */
publicInvitesRouter.use('/:token/payment/upi', upiClaimPageRouter(submittedInvite));

/* ---------- after the form: pay online or in cash (confirmed by OTP) ---------- */

publicInvitesRouter.get('/:token/payment', limiter(60, 15), async (req, res) => {
  res.json({ data: await getInvitePayment(String(req.params.token)) });
});

publicInvitesRouter.post('/:token/payment/orders', limiter(10, 15), async (req, res) => {
  res.status(201).json({ data: await createInviteOrder(String(req.params.token)) });
});

publicInvitesRouter.post('/:token/payment/orders/:orderId/verify', limiter(30, 15), async (req, res) => {
  res.json({ data: await verifyInviteOrder(String(req.params.token), String(req.params.orderId)) });
});

publicInvitesRouter.post('/:token/payment/cash-request', limiter(10, 15), async (req, res) => {
  const input = parse(cashRequestSchema, req.body);
  res.status(201).json({ data: await requestInviteCash(String(req.params.token), input, req.clientIp) });
});

publicInvitesRouter.post('/:token/payment/cash-confirm', limiter(20, 15), async (req, res) => {
  const input = parse(cashConfirmSchema, req.body);
  res.status(201).json({ data: await confirmInviteCash(String(req.params.token), input) });
});
