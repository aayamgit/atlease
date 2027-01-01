import { MAX_PHOTO_BYTES, upiDirectSchema } from '@atlease/shared';
import express, { Router, type Request } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { env } from '../../config/env';
import { audit } from '../../lib/audit';
import { getAuth, getMembership } from '../../lib/auth-context';
import { idParam } from '../../lib/ids';
import { storage } from '../../lib/storage';
import { parse } from '../../lib/validate';
import { authenticate, requirePermission, requireSuperAdmin } from '../../middleware/auth';
import type { PayContext } from '../billing/payment-page';
import {
  addScreenshot,
  approveClaim,
  cancelClaim,
  claimScreenshot,
  createClaim,
  getHostelUpi,
  listPendingClaims,
  rejectClaim,
  saveHostelUpi,
} from './upi.service';

/** "I have paid" on a tenant's payment page; `resolve` turns the link's token into who it is for. */
export function upiClaimPageRouter(resolve: (token: string) => Promise<PayContext>): Router {
  const router = Router({ mergeParams: true });
  const ctx = (req: Request) => resolve(String((req.params as Record<string, string>).token));
  router.use(
    rateLimit({
      windowMs: 15 * 60_000,
      limit: 30,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      keyGenerator: (req) => ipKeyGenerator(req.clientIp ?? req.ip ?? 'unknown'),
      skip: () => env.NODE_ENV === 'test',
      message: { error: { code: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Please wait and try again.' } },
    }),
  );
  router.post('/', async (req, res) => {
    res.status(201).json({ data: await createClaim(await ctx(req)) });
  });
  router.post('/cancel', async (req, res) => {
    await cancelClaim(await ctx(req));
    res.status(204).end();
  });
  router.post('/screenshot', express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: MAX_PHOTO_BYTES }), async (req, res) => {
    res.status(201).json({ data: await addScreenshot(await ctx(req), req.body) });
  });
  return router;
}

/** Owner only: it is their bank account. Mounted at /v1/upi-claims behind authenticate + requireMembership. */
export const upiClaimsRouter = Router();
upiClaimsRouter.use(requirePermission('org.manage'));

upiClaimsRouter.get('/', async (req, res) => {
  res.json({ data: await listPendingClaims(getMembership(req)) });
});

upiClaimsRouter.get('/:claimId/screenshot', async (req, res) => {
  const file = await claimScreenshot(getMembership(req), idParam(req.params.claimId, 'Payment'));
  const object = await storage.get(file.key);
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Cache-Control', 'private, no-store');
  object.body.on('error', () => res.destroy());
  object.body.pipe(res);
});

upiClaimsRouter.post('/:claimId/approve', async (req, res) => {
  const claimId = idParam(req.params.claimId, 'Payment');
  const receipt = await approveClaim(getMembership(req), getAuth(req).userId, claimId);
  await audit(req, {
    action: 'upi_claim.approve',
    entityType: 'Payment',
    entityId: receipt.id,
    meta: { claimId, amount: receipt.amount, receiptNumber: receipt.receiptNumber },
  });
  res.json({ data: receipt });
});

upiClaimsRouter.post('/:claimId/reject', async (req, res) => {
  const claimId = idParam(req.params.claimId, 'Payment');
  await rejectClaim(getMembership(req), getAuth(req).userId, claimId);
  await audit(req, { action: 'upi_claim.reject', entityType: 'UpiClaim', entityId: claimId, meta: {} });
  res.status(204).end();
});

/** Super admin: a hostel's UPI ID. Mounted at /v1/platform/organizations/:orgId/hostels/:hostelId/upi. */
export const platformUpiRouter = Router({ mergeParams: true });
platformUpiRouter.use(authenticate, requireSuperAdmin);
const ids = (req: Request) => {
  const p = req.params as Record<string, string>;
  return { orgId: idParam(p.orgId, 'Organization'), hostelId: idParam(p.hostelId, 'Hostel') };
};

platformUpiRouter.get('/', async (req, res) => {
  const { orgId, hostelId } = ids(req);
  res.json({ data: await getHostelUpi(orgId, hostelId) });
});

platformUpiRouter.put('/', async (req, res) => {
  const { orgId, hostelId } = ids(req);
  const input = parse(upiDirectSchema, req.body);
  await getHostelUpi(orgId, hostelId); // 404 for a hostel of another business
  const saved = await saveHostelUpi(orgId, hostelId, input);
  await audit(req, { action: 'hostel.upi.save', entityType: 'Hostel', entityId: hostelId, organizationId: orgId, meta: { ...input } });
  res.json({ data: saved });
});
