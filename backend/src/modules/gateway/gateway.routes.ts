import { createGatewayOrderSchema, gatewayConfigSchema } from '@atlease/shared';
import express, { Router } from 'express';
import { audit } from '../../lib/audit';
import { getAuth, getMembership } from '../../lib/auth-context';
import { notFound } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { parse } from '../../lib/validate';
import { requirePermission, requireRole } from '../../middleware/auth';
import {
  createStudentOrder,
  getGatewayConfig,
  handleCashfreeWebhook,
  removeGatewayConfig,
  saveGatewayConfig,
  verifyStudentOrder,
} from './gateway.service';

/** Mounted at /v1 behind authenticate + requireMembership. */
export const gatewayRouter = Router();

/* ---------------------- owner: connect Cashfree account -------------------- */

gatewayRouter.get('/organization/payment-gateway', requirePermission('org.manage'), async (req, res) => {
  res.json({ data: await getGatewayConfig(getMembership(req).organizationId) });
});

gatewayRouter.put('/organization/payment-gateway', requirePermission('org.manage'), async (req, res) => {
  const input = parse(gatewayConfigSchema, req.body);
  const m = getMembership(req);
  const config = await saveGatewayConfig(m.organizationId, getAuth(req).userId, input);
  await audit(req, {
    action: 'payment_gateway.save',
    entityType: 'Organization',
    entityId: m.organizationId,
    meta: { environment: input.environment, appId: input.appId },
  });
  res.json({ data: config });
});

gatewayRouter.delete('/organization/payment-gateway', requirePermission('org.manage'), async (req, res) => {
  const m = getMembership(req);
  await removeGatewayConfig(m.organizationId);
  await audit(req, { action: 'payment_gateway.remove', entityType: 'Organization', entityId: m.organizationId });
  res.status(204).end();
});

/* ------------------------ student: pay online ------------------------------ */

gatewayRouter.post('/my/payments/orders', requireRole('student'), async (req, res) => {
  const { invoiceIds } = parse(createGatewayOrderSchema, req.body ?? {});
  const m = getMembership(req);
  if (!m.studentId) throw notFound('Student');
  res.status(201).json({ data: await createStudentOrder(m.organizationId, m.studentId, getAuth(req).userId, invoiceIds) });
});

gatewayRouter.post('/my/payments/orders/:orderId/verify', requireRole('student'), async (req, res) => {
  const m = getMembership(req);
  if (!m.studentId) throw notFound('Student');
  const orderId = String(req.params.orderId);
  res.json({ data: await verifyStudentOrder(m.organizationId, m.studentId, orderId) });
});

/* -------------------------------- webhook ---------------------------------- */

/**
 * Cashfree payment webhooks, one URL per organization. Needs the raw body for the signature,
 * so it is mounted before the JSON body parser.
 */
export const cashfreeWebhookRouter = Router();

cashfreeWebhookRouter.post(
  '/:organizationId',
  express.raw({ type: () => true, limit: '1mb' }),
  async (req, res) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    const status = await handleCashfreeWebhook(String(req.params.organizationId), rawBody, {
      signature: req.get('x-webhook-signature'),
      timestamp: req.get('x-webhook-timestamp'),
    });
    if (status !== 200) logger.warn({ status, organizationId: req.params.organizationId }, 'Cashfree webhook not accepted');
    res.status(status).json({ ok: status === 200 });
  },
);
