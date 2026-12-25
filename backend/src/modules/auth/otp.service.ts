import type { OtpRequestResponseDTO } from '@atlease/shared';
import { env } from '../../config/env';
import { generateOtp, keyedHash, safeEqual } from '../../lib/crypto';
import { AppError, tooManyRequests } from '../../lib/errors';
import { OtpChallenge } from '../../models/identity';
import { logger } from '../../lib/logger';
import { getSmsProvider } from './sms';


const MAX_OTPS_PER_HOUR = 5;
const MAX_VERIFY_ATTEMPTS = 5;

const hashOtp = (phone: string, code: string) => keyedHash(`otp:${phone}:${code}`);

export async function requestOtp(phone: string, ip?: string): Promise<OtpRequestResponseDTO> {
  const now = Date.now();
  const recent = await OtpChallenge.find({ phone, createdAt: { $gte: new Date(now - 3_600_000) } })
    .sort({ createdAt: -1 })
    .select('createdAt')
    .lean();

  if (recent.length >= MAX_OTPS_PER_HOUR) {
    throw tooManyRequests('Too many OTP requests for this number. Please try again in an hour.');
  }
  const last = recent[0];
  const cooldownMs = env.OTP_RESEND_COOLDOWN_SECONDS * 1000;
  if (last && now - last.createdAt.getTime() < cooldownMs) {
    const waitSeconds = Math.ceil((cooldownMs - (now - last.createdAt.getTime())) / 1000);
    throw tooManyRequests(`Please wait ${waitSeconds} seconds before asking for a new OTP.`, { retryAfter: waitSeconds });
  }

  const code = env.OTP_DEV_CODE ?? generateOtp();
  // Only the newest OTP works.
  await OtpChallenge.updateMany({ phone, consumedAt: null }, { $set: { consumedAt: new Date(now) } });
  const challenge = await OtpChallenge.create({
    phone,
    codeHash: hashOtp(phone, code),
    expiresAt: new Date(now + env.OTP_TTL_SECONDS * 1000),
    ip,
  });
  // SMS gateways can take 15+ seconds to answer, so the app gets its reply at once and the SMS
  // goes out in the background. A failed send is logged; the user can ask again after the cooldown.
  void getSmsProvider()
    .sendOtp(phone, code)
    .then((jobId) => (jobId ? OtpChallenge.updateOne({ _id: challenge._id }, { $set: { smsJobId: jobId } }) : null))
    .catch(async (err: unknown) => {
      logger.error({ err, phone }, 'OTP SMS was not sent');
      const details = err instanceof AppError ? (err.details as { errorCode?: string; errorMessage?: string } | undefined) : undefined;
      const reason = details?.errorCode ? `${details.errorCode} ${details.errorMessage ?? ''}`.trim() : err instanceof Error ? err.message : 'unknown';
      await OtpChallenge.updateOne({ _id: challenge._id }, { $set: { smsError: reason.slice(0, 300) } }).catch(() => {});
    });

  return { expiresIn: env.OTP_TTL_SECONDS, resendIn: env.OTP_RESEND_COOLDOWN_SECONDS };
}

/** Throws unless `code` is the latest unexpired OTP for `phone`. A code works once. */
export async function verifyOtp(phone: string, code: string): Promise<void> {
  const challenge = await OtpChallenge.findOneAndUpdate(
    { phone, consumedAt: null, expiresAt: { $gt: new Date() }, attempts: { $lt: MAX_VERIFY_ATTEMPTS } },
    { $inc: { attempts: 1 } },
    { sort: { createdAt: -1 }, returnDocument: 'after' },
  );
  if (!challenge) {
    throw new AppError(400, 'OTP_EXPIRED', 'This OTP has expired or was used too many times. Please request a new one.');
  }
  if (!safeEqual(challenge.codeHash, hashOtp(phone, code))) {
    throw new AppError(400, 'OTP_INVALID', 'Incorrect OTP', {
      attemptsLeft: Math.max(0, MAX_VERIFY_ATTEMPTS - challenge.attempts),
    });
  }
  const consumed = await OtpChallenge.updateOne(
    { _id: challenge._id, consumedAt: null },
    { $set: { consumedAt: new Date() } },
  );
  if (consumed.modifiedCount !== 1) {
    throw new AppError(400, 'OTP_EXPIRED', 'This OTP was already used. Please request a new one.');
  }
}
