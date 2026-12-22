/**
 * Development only: creates (or updates) a demo hostel owner with a password, so the app can
 * log straight in while screens are being built. No OTP or SMS is involved.
 *
 *   npx tsx scripts/seed-demo-owner.ts <phone> <password> ["Business name"]
 *
 * Safe to run again: it only fills in what is missing and resets the password.
 */
import { normalizePhone } from '@atlease/shared';
import mongoose from 'mongoose';
import { env } from '../src/config/env';
import { hashPassword } from '../src/lib/password';
import { Membership, Organization, User } from '../src/models/identity';

async function main() {
  if (env.NODE_ENV === 'production') throw new Error('Refusing to seed a demo account in production');
  const [rawPhone, password, businessName = 'Demo Hostels'] = process.argv.slice(2);
  const phone = rawPhone ? normalizePhone(rawPhone) : null;
  if (!phone || !password || password.length < 8) {
    throw new Error('Usage: npx tsx scripts/seed-demo-owner.ts <10-digit phone> <password of 8+ characters> ["Business name"]');
  }

  await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 15_000 });
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));

  const user =
    (await User.findOne({ phone })) ?? (await User.create({ phone, name: 'Demo Owner' }));
  await User.updateOne(
    { _id: user._id },
    {
      $set: { passwordHash: await hashPassword(password), passwordSetAt: new Date(), failedLoginAttempts: 0 },
      $unset: { lockedUntil: 1 },
    },
  );

  let membership = await Membership.findOne({ userId: user._id, role: 'owner' });
  if (!membership) {
    const org = await Organization.create({
      name: businessName,
      ownerUserId: user._id,
      status: 'trial',
      plan: 'trial',
      trialEndsAt: new Date(Date.now() + env.TRIAL_DAYS * 86_400_000),
    });
    membership = await Membership.create({ userId: user._id, organizationId: org._id, role: 'owner', hostelAccess: 'all' });
    await User.updateOne({ _id: user._id }, { $set: { lastMembershipId: membership._id } });
    console.log(`Created "${businessName}" on a ${env.TRIAL_DAYS}-day trial.`);
  } else {
    console.log('Owner account already existed: password reset.');
  }
  console.log(`Demo owner ready: ${phone}`);
  await mongoose.disconnect();
}

main().catch(async (err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  await mongoose.disconnect();
  process.exit(1);
});
