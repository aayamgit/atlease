import { z } from 'zod';
import { OTP_LENGTH } from '../constants';
import { normalizePhone } from '../format';

export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

/** Calendar date as "YYYY-MM-DD". */
export const isoDateSchema = z.iso.date({ message: 'Use the format YYYY-MM-DD' });

/** Integer paise, up to ₹10 crore. */
export const paiseSchema = z.number().int('Amount must be in paise').min(0).max(1_000_000_000);

export const nameSchema = z.string().trim().min(2, 'Name is too short').max(80);

export const emailSchema = z.email({ message: 'Enter a valid email' }).trim().toLowerCase().max(120);

/** An OTP as typed: exactly OTP_LENGTH digits. */
export const otpCodeSchema = z
  .string()
  .trim()
  .regex(new RegExp(`^\\d{${OTP_LENGTH}}$`), `Enter the ${OTP_LENGTH}-digit OTP`);

/** Accepts common Indian formats and returns E.164 (e.g. "+919876543210"). */
export const phoneSchema = z
  .string()
  .trim()
  .transform((value, ctx) => {
    const phone = normalizePhone(value);
    if (!phone) {
      ctx.addIssue({ code: 'custom', message: 'Enter a valid mobile number' });
      return z.NEVER;
    }
    return phone;
  });

/** "aayamhostel.in" -> "https://aayamhostel.in". Only http(s) addresses are accepted. */
export const websiteSchema = z
  .string()
  .trim()
  .max(200)
  .transform((value, ctx) => {
    const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    if (!/^https?:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(:\d{1,5})?(\/[^\s]*)?$/i.test(withScheme)) {
      ctx.addIssue({ code: 'custom', message: 'Enter a valid website, e.g. aayamhostel.in' });
      return z.NEVER;
    }
    return withScheme.replace(/\/$/, '');
  });

/** Up to three contact numbers, no repeats. */
export const contactPhonesSchema = z
  .array(phoneSchema)
  .max(3, 'Add up to 3 numbers')
  .refine((list) => new Set(list).size === list.length, 'The same number is added twice');

export const addressSchema = z.object({
  line1: z.string().trim().min(3).max(200),
  line2: z.string().trim().max(200).optional(),
  district: z.string().trim().min(2).max(80).optional(),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  pincode: z.string().trim().regex(/^\d{6}$/, 'Pincode must be 6 digits'),
});
export type AddressInput = z.infer<typeof addressSchema>;

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
