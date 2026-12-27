/**
 * "Delete my account" in the app.
 *  - Tenants, staff and people no hostel has added: the login, number, email and password go at
 *    once. What the hostel keeps about them (stay, payments, staff file) is the hostel's record.
 *  - A hostel owner: the login and the whole business close at once. The data stays for up to 30
 *    days, so a mistake can be undone, and is then removed by the platform team.
 */
import type { DeleteAccountDTO } from '@atlease/shared';
import type { Request } from 'express';
import type { ClientSession, Types } from 'mongoose';
import { audit } from '../../lib/audit';
import { getAuth } from '../../lib/auth-context';
import { withTransaction } from '../../lib/db';
import { forbidden, notFound } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { DeviceToken, Membership, Organization, Session, User } from '../../models/identity';

const KEEP_DAYS = 30;

/** The last day the business's data may be kept, "YYYY-MM-DD" in India time. */
export const dataDeletedBy = (requestedAt: Date) =>
  new Date(requestedAt.getTime() + KEEP_DAYS * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

async function endLogins(userId: Types.ObjectId, now: Date, session: ClientSession): Promise<void> {
  await Session.updateMany({ userId, revokedAt: null }, { $set: { revokedAt: now, revokeReason: 'account_deleted' } }, { session });
  await DeviceToken.deleteMany({ userId }, { session });
}

export async function deleteAccount(req: Request): Promise<DeleteAccountDTO> {
  const auth = getAuth(req);
  if (auth.isSuperAdmin) throw forbidden('This number runs the admin panel, so its account cannot be deleted here.');
  const now = new Date();

  const orgId = await withTransaction(async (session) => {
    const user = await User.findById(auth.userId).session(session);
    if (!user) throw notFound('User');
    const org = await Organization.findOne({ ownerUserId: user._id }).session(session);
    await endLogins(user._id, now, session);

    if (org) {
      org.set({ status: 'cancelled', deletionRequestedAt: now });
      await org.save({ session });
      await User.updateOne({ _id: user._id }, { $set: { status: 'disabled', deletedAt: now } }, { session });
      return org._id;
    }

    await Membership.updateMany({ userId: user._id }, { $set: { status: 'archived' } }, { session });
    // The row itself stays: receipts and logs point at it for who did what. Its number is freed,
    // so the person can sign up again.
    await User.updateOne(
      { _id: user._id },
      {
        $set: { status: 'disabled', deletedAt: now, phone: `deleted:${String(user._id)}` },
        $unset: { email: 1, passwordHash: 1, passwordSetAt: 1, signupAs: 1, lastMembershipId: 1, lockedUntil: 1 },
      },
      { session },
    );
    return null;
  });

  await audit(req, { action: 'account.delete', entityType: 'User', entityId: auth.userId, ...(orgId && { organizationId: orgId }) });
  if (orgId) logger.warn({ organizationId: String(orgId), dataDeletedBy: dataDeletedBy(now) }, 'A hostel owner deleted their account: remove its data by this date');
  return { dataDeletedBy: orgId ? dataDeletedBy(now) : null };
}

/** The platform team opened a business again: its owner may log in again. */
export async function restoreOwner(org: { _id: Types.ObjectId; ownerUserId: Types.ObjectId }): Promise<void> {
  await User.updateOne({ _id: org.ownerUserId, deletedAt: { $ne: null } }, { $set: { status: 'active' }, $unset: { deletedAt: 1 } });
  await Organization.updateOne({ _id: org._id }, { $unset: { deletionRequestedAt: 1 } });
}
