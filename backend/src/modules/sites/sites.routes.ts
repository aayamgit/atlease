import { updateOrgSiteSchema } from '@atlease/shared';
import { Router, type Request } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { env } from '../../config/env';
import { audit } from '../../lib/audit';
import { idParam } from '../../lib/ids';
import { storage } from '../../lib/storage';
import { parse } from '../../lib/validate';
import { authenticate, requireSuperAdmin } from '../../middleware/auth';
import { getOrgSite, getPublicSite, getSitePhoto, updateOrgSite } from './sites.service';

/** /v1/public/sites/:slug, no login: what a business's own website shows. */
export const publicSitesRouter = Router();
publicSitesRouter.use(
  rateLimit({
    windowMs: 60_000,
    limit: 300,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => ipKeyGenerator(req.clientIp ?? req.ip ?? 'unknown'),
    skip: () => env.NODE_ENV === 'test',
    message: { error: { code: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Please wait and try again.' } },
  }),
);

publicSitesRouter.get('/:slug', async (req, res) => {
  res.json({ data: await getPublicSite(String(req.params.slug)) });
});

publicSitesRouter.get('/:slug/photos/:photoId', async (req, res) => {
  const photo = await getSitePhoto(String(req.params.slug), idParam(req.params.photoId, 'Photo'));
  const object = await storage.get(photo.key);
  res.setHeader('Content-Type', photo.contentType);
  res.setHeader('Cache-Control', 'public, max-age=3600');
  object.body.on('error', () => res.destroy());
  object.body.pipe(res);
});

/** Super admin: one business's website. Mounted at /v1/platform/organizations/:orgId/site. */
export const platformSiteRouter = Router({ mergeParams: true });
platformSiteRouter.use(authenticate, requireSuperAdmin);
const orgIdOf = (req: Request) => idParam((req.params as Record<string, string>).orgId, 'Organization');

platformSiteRouter.get('/', async (req, res) => {
  res.json({ data: await getOrgSite(orgIdOf(req)) });
});

platformSiteRouter.put('/', async (req, res) => {
  const orgId = orgIdOf(req);
  const input = parse(updateOrgSiteSchema, req.body);
  const site = await updateOrgSite(orgId, input);
  await audit(req, { action: 'organization.site.update', entityType: 'Organization', entityId: orgId, organizationId: orgId, meta: { ...input } });
  res.json({ data: site });
});
