import type { ClientSession, Types } from 'mongoose';
import { env } from '../../config/env';
import { Membership, Organization } from '../../models/identity';

/**
 * Creates a hostel business owned by `userId`, on a free trial, and makes them its owner.
 * Runs inside the caller's transaction. A person can own one business: the unique index on
 * owner memberships turns a second attempt into a duplicate-key error.
 */
export async function createOwnedBusiness(
  session: ClientSession,
  input: { userId: Types.ObjectId | string; name: string; city?: string | undefined; email?: string | undefined },
) {
  const org = await new Organization({
    name: input.name,
    ownerUserId: input.userId,
    status: 'trial',
    plan: 'trial',
    trialEndsAt: new Date(Date.now() + env.TRIAL_DAYS * 86_400_000),
    email: input.email,
    city: input.city,
  }).save({ session });
  const membership = await new Membership({
    userId: input.userId,
    organizationId: org._id,
    role: 'owner',
    hostelAccess: 'all',
  }).save({ session });
  return { org, membership };
}
