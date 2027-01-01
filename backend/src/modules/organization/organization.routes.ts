import { createOrganizationSchema } from '@atlease/shared';
import { Router } from 'express';
import { env } from '../../config/env';
import { audit } from '../../lib/audit';
import { getAuth, getMembership } from '../../lib/auth-context';
import { withTransaction } from '../../lib/db';
import { conflict, notFound } from '../../lib/errors';
import { idOf, isDuplicateKeyError } from '../../lib/ids';
import { parse } from '../../lib/validate';
import { authenticate, requireMembership } from '../../middleware/auth';
import { Membership, Organization, Session, User } from '../../models/identity';
import { listMembershipDTOs, reissueAccessToken } from '../auth/auth.service';
import { createOwnedBusiness } from './organization.service';
import { ensureSiteSlug } from '../sites/sites.service';
import { logger } from '../../lib/logger';

export const organizationRouter = Router();
organizationRouter.use(authenticate);

/**
 * A new hostel owner creates their business. They become its owner and start on a trial.
 * Returns a new access token that acts as the owner.
 */
organizationRouter.post('/onboarding', async (req, res) => {
  const input = parse(createOrganizationSchema, req.body);
  const auth = getAuth(req);

  if (await Membership.exists({ userId: auth.userId, role: 'owner' })) {
    throw conflict('You already own a hostel business on Atlease', 'ALREADY_OWNER');
  }

  let created;
  try {
    created = await withTransaction(async (session) => {
      const { org, membership } = await createOwnedBusiness(session, {
        userId: auth.userId,
        name: input.name,
        city: input.city,
        email: input.email,
      });
      await User.updateOne(
        { _id: auth.userId },
        { $set: { name: input.ownerName, lastMembershipId: membership._id, ...(input.email ? { email: input.email } : {}) } },
        { session },
      );
      await Session.updateOne({ _id: auth.sessionId }, { $set: { activeMembershipId: membership._id } }, { session });
      return { org, membership };
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) throw conflict('You already own a hostel business on Atlease', 'ALREADY_OWNER');
    throw err;
  }

  // Its website; if this fails, the next start-up or visit to the admin page gives it one.
  await ensureSiteSlug(created.org._id).catch((err: unknown) => logger.error({ err }, 'Could not give a website address'));
  const membershipId = idOf(created.membership._id);
  await audit(req, {
    action: 'organization.create',
    entityType: 'Organization',
    entityId: created.org._id,
    organizationId: created.org._id,
  });

  res.status(201).json({
    data: {
      accessToken: await reissueAccessToken(auth, membershipId),
      expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
      activeMembershipId: membershipId,
      memberships: await listMembershipDTOs(auth.userId),
    },
  });
});

/** The caller's current organization. */
organizationRouter.get('/current', requireMembership, async (req, res) => {
  const org = await Organization.findById(getMembership(req).organizationId).lean();
  if (!org) throw notFound('Organization');
  res.json({
    data: {
      id: idOf(org._id),
      name: org.name,
      status: org.status,
      plan: org.plan,
      trialEndsAt: org.trialEndsAt?.toISOString() ?? null,
      email: org.email ?? null,
      city: org.city ?? null,
    },
  });
});
