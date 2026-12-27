import {
  deleteAccountSchema,
  logoutSchema,
  otpRequestSchema,
  type PhoneStatusDTO,
  otpVerifySchema,
  passwordLoginSchema,
  resetPasswordSchema,
  pushTokenSchema,
  refreshSchema,
  registerSchema,
  switchMembershipSchema,
  updateProfileSchema,
} from '@atlease/shared';
import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { env } from '../../config/env';
import { getAuth } from '../../lib/auth-context';
import { badRequest } from '../../lib/errors';
import { parse } from '../../lib/validate';
import { authenticate } from '../../middleware/auth';
import { DeviceToken, Membership, User } from '../../models/identity';
import { Student } from '../../models/residents';
import { sendPushToUsers } from '../notifications/push.service';
import {
  getSessionInfo,
  loginWithOtp,
  loginWithPassword,
  resetPasswordWithOtp,
  logout,
  refreshSession,
  registerWithOtp,
  switchMembership,
  toUserDTO,
} from './auth.service';
import { deleteAccount } from './delete-account';
import { requestOtp } from './otp.service';

const limiter = (limit: number, windowMinutes: number) =>
  rateLimit({
    windowMs: windowMinutes * 60_000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // Count per visitor, including visitors coming through the web apps' servers.
    keyGenerator: (req) => ipKeyGenerator(req.clientIp ?? req.ip ?? 'unknown'),
    skip: () => env.NODE_ENV === 'test',
    message: { error: { code: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Please wait and try again.' } },
  });

/* ------------------------------ /v1/auth/... ------------------------------ */

export const authRouter = Router();

authRouter.post('/otp/request', limiter(10, 15), async (req, res) => {
  const { phone } = parse(otpRequestSchema, req.body);
  res.json({ data: await requestOtp(phone, req.clientIp) });
});

/**
 * "New user" for tenants and staff: they can set a password only after a hostel has added their
 * number. Says whether it has been added and whether it already has a password. Rate-limited.
 */
authRouter.post('/phone-status', limiter(10, 15), async (req, res) => {
  const { phone } = parse(otpRequestSchema, req.body);
  const user = await User.findOne({ phone }).select('+passwordHash').lean();
  const [asStaff, asTenant] = await Promise.all([
    user ? Membership.exists({ userId: user._id, status: 'active', role: { $nin: ['owner'] } }) : null,
    Student.exists({ phone, status: { $in: ['reserved', 'active', 'on_leave', 'notice'] } }),
  ]);
  const data: PhoneStatusDTO = { added: Boolean(asStaff || asTenant), hasPassword: Boolean(user?.passwordHash) };
  res.json({ data });
});

authRouter.post('/otp/verify', limiter(20, 15), async (req, res) => {
  const input = parse(otpVerifySchema, req.body);
  res.json({ data: await loginWithOtp(input, { ip: req.clientIp, userAgent: req.get('user-agent') }) });
});

authRouter.post('/login', limiter(20, 15), async (req, res) => {
  const input = parse(passwordLoginSchema, req.body);
  res.json({ data: await loginWithPassword(input, { ip: req.clientIp, userAgent: req.get('user-agent') }) });
});

/** Sets a first or new password after an OTP; logs in on this device and out everywhere else. */
authRouter.post('/password/reset', limiter(20, 15), async (req, res) => {
  const input = parse(resetPasswordSchema, req.body);
  res.json({ data: await resetPasswordWithOtp(input, { ip: req.clientIp, userAgent: req.get('user-agent') }) });
});

/** Sign up with an OTP. A hostel owner's business and first hostel are created at the same time. */
authRouter.post('/register', limiter(10, 15), async (req, res) => {
  const input = parse(registerSchema, req.body);
  res.status(201).json({ data: await registerWithOtp(input, { ip: req.clientIp, userAgent: req.get('user-agent') }) });
});

authRouter.post('/refresh',limiter(120, 15), async (req, res) => {
  const { refreshToken } = parse(refreshSchema, req.body);
  res.json({ data: await refreshSession(refreshToken) });
});

authRouter.post('/logout', async (req, res) => {
  const { refreshToken } = parse(logoutSchema, req.body ?? {});
  if (refreshToken) await logout(refreshToken);
  res.status(204).end();
});

authRouter.get('/me', authenticate, async (req, res) => {
  res.json({ data: await getSessionInfo(getAuth(req)) });
});

authRouter.post('/switch', authenticate, async (req, res) => {
  const { membershipId } = parse(switchMembershipSchema, req.body);
  res.json({ data: await switchMembership(getAuth(req), membershipId) });
});

/* -------------------------------- /v1/me/... ------------------------------ */

export const meRouter = Router();
meRouter.use(authenticate);

meRouter.patch('/', async (req, res) => {
  const input = parse(updateProfileSchema, req.body);
  const user = await User.findByIdAndUpdate(getAuth(req).userId, { $set: input }, { returnDocument: 'after' }).lean();
  if (!user) throw badRequest('User not found');
  res.json({ data: toUserDTO(user) });
});

/** Deletes the caller's account. App stores require this inside the app. */
meRouter.post('/delete-account', limiter(5, 15), async (req, res) => {
  parse(deleteAccountSchema, req.body);
  res.json({ data: await deleteAccount(req) });
});

/** Registers this device's push token (Firebase's on Android, Apple's on iPhone). */
meRouter.post('/push-tokens', async (req, res) => {
  const { token, platform } = parse(pushTokenSchema, req.body);
  const auth = getAuth(req);
  await DeviceToken.findOneAndUpdate(
    { token },
    { $set: { userId: auth.userId, sessionId: auth.sessionId, platform, lastSeenAt: new Date() } },
    { upsert: true },
  );
  res.status(204).end();
});

meRouter.delete('/push-tokens/:token', async (req, res) => {
  await DeviceToken.deleteOne({ token: req.params.token, userId: getAuth(req).userId });
  res.status(204).end();
});

/** Sends a test notification to all of the caller's devices: handy for checking the Firebase setup. */
meRouter.post('/push-test', limiter(5, 1), async (req, res) => {
  const result = await sendPushToUsers([getAuth(req).userId], {
    title: 'Atlease test notification',
    body: 'Push notifications are working on this device.',
    data: { type: 'test' },
  });
  res.json({ data: result });
});
