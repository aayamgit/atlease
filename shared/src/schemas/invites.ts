import { z } from 'zod';
import { STUDENT_DOCUMENT_KINDS } from '../constants';
import { isoDateSchema, nameSchema, objectIdSchema, paiseSchema, phoneSchema } from './common';
import { studentProfileSchema } from './people';

/**
 * The owner keeps a bed for a new tenant and sends them a link; the tenant fills in their own
 * admission form on the website after proving their number with an OTP.
 */
export const createInviteSchema = z.object({
  name: nameSchema,
  phone: phoneSchema,
  bedId: objectIdSchema,
  admissionDate: isoDateSchema,
  /** Agreed rent per month in paise. Defaults to the bed's or room's rent. */
  monthlyRent: paiseSchema.optional(),
  /** Defaults to the room's caution money. */
  cautionMoney: paiseSchema.optional(),
  /** One-time extra amount (admission fee etc.), added to the first bill. */
  extraAmount: paiseSchema.optional(),
});
export type CreateInviteInput = z.infer<typeof createInviteSchema>;

export const documentKindQuerySchema = z.object({
  kind: z.enum(STUDENT_DOCUMENT_KINDS, { message: 'Say which paper this is' }),
});

/** What the tenant sends from the website: the OTP and their details. The phone is the invite's. */
export const submitInviteSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit OTP'),
  student: studentProfileSchema.omit({ phone: true }),
});
export type SubmitInviteInput = z.infer<typeof submitInviteSchema>;
