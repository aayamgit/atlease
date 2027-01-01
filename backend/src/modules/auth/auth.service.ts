import {
  resolvePermissions,
  type LoginResponseDTO,
  type MembershipDTO,
  type OtpVerifyInput,
  type PasswordLoginInput,
  type ResetPasswordInput,
  type RefreshResponseDTO,
  type RegisterInput,
  type SessionInfoDTO,
  type SignupAccountType,
  type SwitchMembershipResponseDTO,
  type UserDTO,
} from '@atlease/shared';
import type { Types } from 'mongoose';
import { env } from '../../config/env';
import type { AuthContext } from '../../lib/auth-context';
import { randomToken, safeEqual, sha256 } from '../../lib/crypto';
import { withTransaction } from '../../lib/db';
import { AppError, conflict, forbidden, notFound, tooManyRequests, unauthorized } from '../../lib/errors';
import { hashPassword, verifyPassword } from '../../lib/password';
import { idOf, isDuplicateKeyError, isObjectIdString } from '../../lib/ids';
import { signAccessToken } from '../../lib/jwt';
import { AuditLog, DeviceToken, Membership, Organization, Session, User, type SessionDoc, type UserDoc } from '../../models/identity';
import { Hostel } from '../../models/property';
import { Student } from '../../models/residents';
import { freeHostelCode } from '../hostels/hostel-code';
import { syncStaffMemberCodes } from '../members/member-codes';
import { createOwnedBusiness } from '../organization/organization.service';
import { verifyOtp } from './otp.service';
import { ensureSiteSlug } from '../sites/sites.service';
import { logger } from '../../lib/logger';

/** A parallel request may still present the previous refresh token for this long after rotation. */
const REFRESH_GRACE_MS = 30_000;

type DeviceInfo = OtpVerifyInput['device'];

interface RequestMeta {
  ip?: string | undefined;
  userAgent?: string | undefined;
}

export function toUserDTO(user: {
  _id: Types.ObjectId;
  phone: string;
  name?: string | null | undefined;
  email?: string | null | undefined;
  signupAs?: SignupAccountType | null | undefined;
}): UserDTO {
  return {
    id: idOf(user._id),
    phone: user.phone,
    name: user.name ?? null,
    email: user.email ?? null,
    signupAs: user.signupAs ?? null,
  };
}

export async function listMembershipDTOs(userId: Types.ObjectId | string): Promise<MembershipDTO[]> {
  const memberships = await Membership.find({ userId, status: 'active' }).sort({ createdAt: 1 }).lean();
  const orgs = await Organization.find({ _id: { $in: memberships.map((m) => m.organizationId) } })
    .select('name status')
    .lean();
  const orgById = new Map(orgs.map((o) => [idOf(o._id), o]));

  return memberships.flatMap((m): MembershipDTO[] => {
    const org = orgById.get(idOf(m.organizationId));
    if (!org) return [];
    return [
      {
        id: idOf(m._id),
        role: m.role,
        status: m.status,
        organization: { id: idOf(org._id), name: org.name, status: org.status },
        hostelAccess: m.hostelAccess,
        hostelIds: m.hostelIds.map(idOf),
        memberCodes: (m.memberCodes ?? []).map((c) => ({ hostelId: idOf(c.hostelId), code: c.code })),
        permissions: resolvePermissions(m.role, m.extraPermissions, m.revokedPermissions),
        studentId: m.studentId ? idOf(m.studentId) : null,
      },
    ];
  });
}

function pickDefaultMembership(memberships: MembershipDTO[], preferredId: string | null): string | null {
  if (preferredId && memberships.some((m) => m.id === preferredId)) return preferredId;
  return memberships.find((m) => m.role === 'owner')?.id ?? memberships[0]?.id ?? null;
}

/**
 * A tenant normally gets their login when the hostel admits them. One who deleted the account while
 * still living there and now proves the number again gets the tenant pages back.
 */
async function linkLivingTenant(user: UserDoc): Promise<void> {
  const students = await Student.find({ phone: user.phone, status: { $in: ['reserved', 'active', 'on_leave', 'notice'] } })
    .select('organizationId hostelId')
    .lean();
  for (const s of students) {
    await Student.updateOne({ _id: s._id }, { $set: { userId: user._id } });
    await Membership.updateOne(
      { organizationId: s.organizationId, userId: user._id, role: 'student' },
      { $set: { status: 'active', studentId: s._id, hostelAccess: 'selected', hostelIds: s.hostelId ? [s.hostelId] : [] } },
      { upsert: true },
    );
  }
}

async function findOrCreateUser(phone: string) {
  const existing = await User.findOne({ phone });
  if (existing) return { user: existing, isNew: false };
  try {
    const user = await User.create({ phone });
    await linkLivingTenant(user);
    return { user, isNew: true };
  } catch (err) {
    // Two logins for a new number at the same moment: use the one that won.
    if (!isDuplicateKeyError(err)) throw err;
    const user = await User.findOne({ phone });
    if (!user) throw err;
    return { user, isNew: false };
  }
}

const refreshExpiry = (from: Date) => new Date(from.getTime() + env.REFRESH_TOKEN_TTL_DAYS * 86_400_000);

async function accessTokenForSession(session: SessionDoc): Promise<string> {
  let mid: string | undefined;
  if (session.activeMembershipId) {
    const stillActive = await Membership.exists({
      _id: session.activeMembershipId,
      userId: session.userId,
      status: 'active',
    });
    if (stillActive) mid = idOf(session.activeMembershipId);
  }
  return signAccessToken({ sub: idOf(session.userId), sid: session.id, mid });
}

/** Opens a session on a new device for a user who has just proved who they are. */
async function issueLogin(user: UserDoc, device: DeviceInfo | undefined, meta: RequestMeta, isNewUser: boolean): Promise<LoginResponseDTO> {
  if (user.status !== 'active') {
    throw user.deletedAt
      ? forbidden('This account was deleted by its owner. To get it back within 30 days, contact atLease support.', 'ACCOUNT_DELETED')
      : forbidden('This account is disabled', 'ACCOUNT_DISABLED');
  }
  const memberships = await listMembershipDTOs(user._id);
  const activeMembershipId = pickDefaultMembership(
    memberships,
    user.lastMembershipId ? idOf(user.lastMembershipId) : null,
  );

  const now = new Date();
  const secret = randomToken();
  const session = await Session.create({
    userId: user._id,
    refreshHash: sha256(secret),
    activeMembershipId,
    device,
    ip: meta.ip,
    userAgent: meta.userAgent,
    lastUsedAt: now,
    expiresAt: refreshExpiry(now),
  });
  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: now } });

  return {
    accessToken: await signAccessToken({ sub: user.id, sid: session.id, mid: activeMembershipId ?? undefined }),
    refreshToken: `${session.id}.${secret}`,
    expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
    user: toUserDTO(user),
    memberships,
    activeMembershipId,
    isSuperAdmin: env.SUPER_ADMIN_PHONES.includes(user.phone),
    isNewUser,
  };
}

export async function loginWithOtp(input: OtpVerifyInput, meta: RequestMeta): Promise<LoginResponseDTO> {
  await verifyOtp(input.phone, input.code);
  const { user, isNew } = await findOrCreateUser(input.phone);
  return issueLogin(user, input.device, meta, isNew);
}

const MAX_PASSWORD_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

/** Mobile number + password. Five wrong passwords lock password login for 15 minutes. */
export async function loginWithPassword(input: PasswordLoginInput, meta: RequestMeta): Promise<LoginResponseDTO> {
  const user = await User.findOne({ phone: input.phone }).select('+passwordHash');
  if (!user?.passwordHash) {
    throw new AppError(400, 'PASSWORD_NOT_SET', 'No password is set for this number yet. Verify it with an OTP to create one.');
  }
  const now = Date.now();
  if (user.lockedUntil && user.lockedUntil.getTime() > now) {
    const minutes = Math.ceil((user.lockedUntil.getTime() - now) / 60_000);
    throw tooManyRequests(`Too many wrong passwords. Try again in ${minutes} minute(s), or reset your password with an OTP.`);
  }
  if (!(await verifyPassword(input.password, user.passwordHash))) {
    const attempts = (user.failedLoginAttempts ?? 0) + 1;
    const locked = attempts >= MAX_PASSWORD_ATTEMPTS;
    await User.updateOne(
      { _id: user._id },
      locked
        ? { $set: { failedLoginAttempts: 0, lockedUntil: new Date(now + LOCK_MINUTES * 60_000) } }
        : { $set: { failedLoginAttempts: attempts } },
    );
    throw new AppError(400, 'WRONG_PASSWORD', 'Wrong mobile number or password', {
      attemptsLeft: locked ? 0 : MAX_PASSWORD_ATTEMPTS - attempts,
    });
  }
  await User.updateOne({ _id: user._id }, { $set: { failedLoginAttempts: 0 }, $unset: { lockedUntil: 1 } });
  return issueLogin(user, input.device, meta, false);
}

/**
 * First password and forgotten password. The OTP proves the number; the new password replaces any
 * old one and every other device is logged out.
 */
export async function resetPasswordWithOtp(input: ResetPasswordInput, meta: RequestMeta): Promise<LoginResponseDTO> {
  await verifyOtp(input.phone, input.code);
  const { user, isNew } = await findOrCreateUser(input.phone);
  await User.updateOne(
    { _id: user._id },
    { $set: { passwordHash: await hashPassword(input.password), passwordSetAt: new Date(), failedLoginAttempts: 0 }, $unset: { lockedUntil: 1 } },
  );
  await Session.updateMany({ userId: user._id, revokedAt: null }, { $set: { revokedAt: new Date(), revokeReason: 'password_reset' } });
  return issueLogin(user, input.device, meta, isNew);
}

/**
 * Sign up. The OTP proves the number; then the person gets a password and, for a hostel owner,
 * a business on a free trial with their first hostel in it. Everything is saved together or not
 * at all. Students, wardens and guardians get an account only: a hostel still has to add them.
 */
export async function registerWithOtp(input: RegisterInput, meta: RequestMeta): Promise<LoginResponseDTO> {
  await verifyOtp(input.phone, input.code);

  const existing = await User.findOne({ phone: input.phone }).select('+passwordHash').lean();
  if (existing?.passwordHash) {
    throw conflict('This number already has an account. Log in, or use Forgot password.', 'ACCOUNT_EXISTS');
  }
  const { user, isNew } = await findOrCreateUser(input.phone);
  if (input.accountType === 'owner' && (await Membership.exists({ userId: user._id, role: 'owner' }))) {
    throw conflict('You already own a hostel business on Atlease. Please log in.', 'ALREADY_OWNER');
  }

  const passwordHash = await hashPassword(input.password);
  const hostelCode = input.hostel ? await freeHostelCode(input.hostel.name) : null;
  let created: { orgId: Types.ObjectId; hostelId: Types.ObjectId } | null = null;
  try {
    created = await withTransaction(async (session) => {
      let result: { orgId: Types.ObjectId; hostelId: Types.ObjectId; membershipId: Types.ObjectId } | null = null;
      if (input.accountType === 'owner' && input.hostel) {
        const h = input.hostel;
        // The owner's own number is the hostel's number unless they gave others.
        const phones = h.contactPhones?.length ? h.contactPhones : [h.contactPhone ?? input.phone];
        const { org, membership } = await createOwnedBusiness(session, {
          userId: user._id,
          name: h.name,
          city: h.address?.city,
        });
        const [hostel] = await Hostel.create(
          [
            {
              organizationId: org._id,
              name: h.name,
              code: hostelCode ?? (await freeHostelCode(h.name)),
              unitType: h.unitType,
              category: h.category,
              address: h.address,
              contactPhones: phones,
              contactPhone: phones[0],
              email: h.email,
              website: h.website,
              totalRooms: h.totalRooms,
              totalBeds: h.totalBeds,
              ...(h.messEnabled !== undefined ? { messEnabled: h.messEnabled } : {}),
            },
          ],
          { session },
        );
        if (!hostel) throw new Error('Hostel was not created');
        result = { orgId: org._id, hostelId: hostel._id, membershipId: membership._id };
      }
      await User.updateOne(
        { _id: user._id },
        {
          $set: {
            name: input.name,
            signupAs: input.accountType,
            passwordHash,
            passwordSetAt: new Date(),
            failedLoginAttempts: 0,
            ...(result ? { lastMembershipId: result.membershipId } : {}),
          },
          $unset: { lockedUntil: 1 },
        },
        { session },
      );
      return result;
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) throw conflict('You already own a hostel business on Atlease. Please log in.', 'ALREADY_OWNER');
    throw err;
  }

  if (created) {
    await syncStaffMemberCodes(created.orgId);
    // Its website; if this fails, the next start-up or visit to the admin page gives it one.
    await ensureSiteSlug(created.orgId).catch((err: unknown) => logger.error({ err }, 'Could not give a website address'));
    // Best effort, like every audit entry: a failed write never fails the sign up.
    await AuditLog.insertMany(
      [
        { organizationId: created.orgId, actorUserId: user._id, action: 'organization.create', entityType: 'Organization', entityId: created.orgId, ip: meta.ip },
        { organizationId: created.orgId, actorUserId: user._id, action: 'hostel.create', entityType: 'Hostel', entityId: created.hostelId, ip: meta.ip, meta: { source: 'signup' } },
      ],
    ).catch(() => undefined);
  }

  const fresh = await User.findById(user._id);
  if (!fresh) throw notFound('User');
  return issueLogin(fresh, input.device, meta, isNew);
}

function splitRefreshToken(token: string): { sessionId: string; secret: string } {
  const dot = token.indexOf('.');
  const sessionId = token.slice(0, dot);
  const secret = token.slice(dot + 1);
  if (dot <= 0 || !isObjectIdString(sessionId) || secret.length < 20) {
    throw unauthorized('Your session has ended. Please log in again.', 'SESSION_EXPIRED');
  }
  return { sessionId, secret };
}

/**
 * Exchanges a refresh token for a new access token and rotates the refresh token.
 * Presenting an old refresh token outside the grace window revokes the session:
 * it means the token was copied.
 */
export async function refreshSession(refreshToken: string): Promise<RefreshResponseDTO> {
  const { sessionId, secret } = splitRefreshToken(refreshToken);
  const session = await Session.findById(sessionId);
  const now = new Date();
  if (!session || session.revokedAt || session.expiresAt <= now) {
    throw unauthorized('Your session has ended. Please log in again.', 'SESSION_EXPIRED');
  }

  const user = await User.findById(session.userId).select('status').lean();
  if (!user || user.status !== 'active') {
    await Session.updateOne({ _id: session._id }, { $set: { revokedAt: now, revokeReason: 'account_disabled' } });
    throw unauthorized('This account is disabled', 'ACCOUNT_DISABLED');
  }

  const presented = sha256(secret);
  if (safeEqual(presented, session.refreshHash)) {
    const nextSecret = randomToken();
    const rotated = await Session.findOneAndUpdate(
      { _id: session._id, refreshHash: presented, revokedAt: null },
      {
        $set: {
          refreshHash: sha256(nextSecret),
          prevRefreshHash: presented,
          rotatedAt: now,
          lastUsedAt: now,
          expiresAt: refreshExpiry(now),
        },
      },
      { returnDocument: 'after' },
    );
    if (rotated) {
      return {
        accessToken: await accessTokenForSession(rotated),
        refreshToken: `${sessionId}.${nextSecret}`,
        expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
      };
    }
    // A parallel request rotated it first: fall through to the grace check.
  }

  const latest = await Session.findById(sessionId);
  if (
    latest &&
    !latest.revokedAt &&
    latest.prevRefreshHash &&
    latest.rotatedAt &&
    safeEqual(presented, latest.prevRefreshHash) &&
    now.getTime() - latest.rotatedAt.getTime() < REFRESH_GRACE_MS
  ) {
    return { accessToken: await accessTokenForSession(latest), expiresIn: env.ACCESS_TOKEN_TTL_SECONDS };
  }

  await Session.updateOne({ _id: sessionId }, { $set: { revokedAt: now, revokeReason: 'refresh_token_reuse' } });
  throw unauthorized('Your session has ended. Please log in again.', 'SESSION_REVOKED');
}

/** Ends the session the refresh token belongs to. Unknown tokens are ignored. */
export async function logout(refreshToken: string): Promise<void> {
  const dot = refreshToken.indexOf('.');
  const sessionId = refreshToken.slice(0, dot);
  if (dot <= 0 || !isObjectIdString(sessionId)) return;
  const session = await Session.findById(sessionId).select('refreshHash prevRefreshHash').lean();
  if (!session) return;
  const presented = sha256(refreshToken.slice(dot + 1));
  const matches =
    safeEqual(presented, session.refreshHash) ||
    (session.prevRefreshHash ? safeEqual(presented, session.prevRefreshHash) : false);
  if (!matches) return;
  await Promise.all([
    Session.updateOne({ _id: sessionId, revokedAt: null }, { $set: { revokedAt: new Date(), revokeReason: 'logout' } }),
    DeviceToken.deleteMany({ sessionId }),
  ]);
}

export async function getSessionInfo(auth: AuthContext): Promise<SessionInfoDTO> {
  const user = await User.findById(auth.userId).lean();
  if (!user) throw unauthorized();
  return {
    user: toUserDTO(user),
    memberships: await listMembershipDTOs(auth.userId),
    activeMembershipId: auth.membership?.id ?? null,
    isSuperAdmin: auth.isSuperAdmin,
  };
}

export async function switchMembership(
  auth: AuthContext,
  membershipId: string,
): Promise<SwitchMembershipResponseDTO> {
  const membership = await Membership.findOne({ _id: membershipId, userId: auth.userId, status: 'active' })
    .select('_id')
    .lean();
  if (!membership) throw notFound('Membership');
  await Promise.all([
    Session.updateOne({ _id: auth.sessionId }, { $set: { activeMembershipId: membership._id } }),
    User.updateOne({ _id: auth.userId }, { $set: { lastMembershipId: membership._id } }),
  ]);
  return {
    accessToken: await signAccessToken({ sub: auth.userId, sid: auth.sessionId, mid: membershipId }),
    expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
    activeMembershipId: membershipId,
  };
}

/** Issues a fresh access token for the caller's session, e.g. after their memberships changed. */
export async function reissueAccessToken(auth: AuthContext, membershipId: string): Promise<string> {
  await Session.updateOne({ _id: auth.sessionId }, { $set: { activeMembershipId: membershipId } });
  return signAccessToken({ sub: auth.userId, sid: auth.sessionId, mid: membershipId });
}
