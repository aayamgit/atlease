import { z } from 'zod';
import { DEVICE_PLATFORMS, SIGNUP_ACCOUNT_TYPES } from '../constants';
import { emailSchema, nameSchema, objectIdSchema, otpCodeSchema, phoneSchema } from './common';
import { signupHostelSchema } from './hostel';

export const deviceInfoSchema = z.object({
  platform: z.enum(DEVICE_PLATFORMS),
  name: z.string().trim().max(100).optional(),
  appVersion: z.string().trim().max(30).optional(),
});

export const otpRequestSchema = z.object({ phone: phoneSchema });
export type OtpRequestInput = z.infer<typeof otpRequestSchema>;

export const otpVerifySchema = z.object({
  phone: phoneSchema,
  code: otpCodeSchema,
  device: deviceInfoSchema.optional(),
});
export type OtpVerifyInput = z.infer<typeof otpVerifySchema>;

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password is too long');

export const passwordLoginSchema = z.object({
  phone: phoneSchema,
  password: z.string().min(1, 'Enter your password').max(72),
  device: deviceInfoSchema.optional(),
});
export type PasswordLoginInput = z.infer<typeof passwordLoginSchema>;

/** First-time password and forgotten password: prove the number with an OTP, then choose a password. */
export const resetPasswordSchema = z.object({
  phone: phoneSchema,
  code: otpCodeSchema,
  password: passwordSchema,
  device: deviceInfoSchema.optional(),
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

/**
 * Sign up: prove the number with an OTP, choose a password, say who you are. A hostel owner
 * also adds their first hostel and gets a business on a free trial.
 */
export const registerSchema = z
  .object({
    phone: phoneSchema,
    code: otpCodeSchema,
    password: passwordSchema,
    name: nameSchema,
    accountType: z.enum(SIGNUP_ACCOUNT_TYPES, { message: 'Choose who you are' }),
    hostel: signupHostelSchema.optional(),
    device: deviceInfoSchema.optional(),
  })
  .refine((v) => v.accountType !== 'owner' || v.hostel !== undefined, {
    message: 'Add your hostel details',
    path: ['hostel'],
  });
export type RegisterInput = z.infer<typeof registerSchema>;

export const refreshSchema = z.object({ refreshToken: z.string().min(20).max(500) });

export const logoutSchema = z.object({ refreshToken: z.string().min(20).max(500).optional() });

export const switchMembershipSchema = z.object({ membershipId: objectIdSchema });

export const pushTokenSchema = z.object({
  token: z.string().trim().min(10).max(4096),
  platform: z.enum(DEVICE_PLATFORMS),
});

export const updateProfileSchema = z
  .object({ name: nameSchema.optional(), email: emailSchema.optional() })
  .refine((v) => v.name !== undefined || v.email !== undefined, { message: 'Nothing to update' });

/** Typed by hand, so an account is never deleted by one wrong tap. */
export const deleteAccountSchema = z.object({
  confirm: z.string().trim().toUpperCase().refine((v) => v === 'DELETE', { message: 'Type DELETE to confirm' }),
});

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2, 'Name is too short').max(120),
  ownerName: nameSchema,
  email: emailSchema.optional(),
  city: z.string().trim().max(80).optional(),
});
export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;
