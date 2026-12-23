import { gatewayConfigSchema } from '@atlease/shared';
import { Router, type Request } from 'express';
import { audit } from '../../lib/audit';
import { getAuth } from '../../lib/auth-context';
import { notFound } from '../../lib/errors';
import { idParam } from '../../lib/ids';
import { parse } from '../../lib/validate';
import { authenticate, requireSuperAdmin } from '../../middleware/auth';
import { Organization } from '../../models/identity';
import { listGatewayConfigs, removeGatewayConfig, saveGatewayConfig } from './gateway.service';

/**
 * Super admin: Cashfree keys for one business. Mounted at
 * /v1/platform/organizations/:orgId/payment-gateways.
 *   GET                       the business's keys and each hostel's
 *   PUT|DELETE /business      keys for every hostel without its own
 *   PUT|DELETE /hostels/:id   keys for one hostel, whose money goes to a different account
 */
export const platformGatewayRouter = Router({ mergeParams: true });
platformGatewayRouter.use(authenticate, requireSuperAdmin);

async function orgOf(req: Request): Promise<string> {
  const orgId = idParam((req.params as Record<string, string>).orgId, 'Organization');
  if (!(await Organization.exists({ _id: orgId }))) throw notFound('Organization');
  return orgId;
}

platformGatewayRouter.get('/', async (req, res) => {
  res.json({ data: await listGatewayConfigs(await orgOf(req)) });
});

async function save(req: Request, hostelId: string | null) {
  const orgId = await orgOf(req);
  const input = parse(gatewayConfigSchema, req.body);
  const config = await saveGatewayConfig(orgId, getAuth(req).userId, input, hostelId);
  await audit(req, {
    action: 'payment_gateway.save',
    entityType: hostelId ? 'Hostel' : 'Organization',
    entityId: hostelId ?? orgId,
    organizationId: orgId,
    meta: { environment: input.environment, appId: input.appId, hostelId, by: 'super_admin' },
  });
  return config;
}

async function remove(req: Request, hostelId: string | null) {
  const orgId = await orgOf(req);
  await removeGatewayConfig(orgId, hostelId);
  await audit(req, {
    action: 'payment_gateway.remove',
    entityType: hostelId ? 'Hostel' : 'Organization',
    entityId: hostelId ?? orgId,
    organizationId: orgId,
    meta: { hostelId, by: 'super_admin' },
  });
}

platformGatewayRouter.put('/business', async (req, res) => {
  res.json({ data: await save(req, null) });
});

platformGatewayRouter.delete('/business', async (req, res) => {
  await remove(req, null);
  res.status(204).end();
});

platformGatewayRouter.put('/hostels/:hostelId', async (req, res) => {
  res.json({ data: await save(req, idParam(req.params.hostelId, 'Hostel')) });
});

platformGatewayRouter.delete('/hostels/:hostelId', async (req, res) => {
  await remove(req, idParam(req.params.hostelId, 'Hostel'));
  res.status(204).end();
});
