import { z } from 'zod';
import { STUDENT_DOCUMENT_KINDS } from '../constants';
import { isoDateSchema, nameSchema, objectIdSchema, otpCodeSchema, paiseSchema, phoneSchema } from './common';
import { studentProfileSchema } from './people';

/**
 * The owner keeps a bed for a new tenant and sends them a link; the tenant fills in their own
 * admission form on the website after proving their number with an OTP.
 */
export const createInviteSchema = z
  .object({
    name: nameSchema,
    phone: phoneSchema,
    bedId: objectIdSchema,
    admissionDate: isoDateSchema,
    /** Required: when the tenant is expected to leave. */
    expectedCheckoutDate: isoDateSchema,
    /** Agreed rent per month in paise. Defaults to the bed's or room's rent. */
    monthlyRent: paiseSchema.optional(),
    /** Defaults to the room's caution money. */
    cautionMoney: paiseSchema.optional(),
    /** One-time extra amount (admission fee etc.), added to the first bill. */
    extraAmount: paiseSchema.optional(),
    /** For a tenant who already lives here: the link takes the form only and never asks for money. */
    formOnly: z.boolean().optional(),
  })
  .refine((v) => v.expectedCheckoutDate > v.admissionDate, {
    message: 'Check-out date must be after the joining date',
    path: ['expectedCheckoutDate'],
  });
export type CreateInviteInput = z.infer<typeof createInviteSchema>;

/** Corrects an open link. A new number gets a new link. */
export const updateInviteSchema = z
  .object({ name: nameSchema, phone: phoneSchema, admissionDate: isoDateSchema, expectedCheckoutDate: isoDateSchema })
  .refine((v) => v.expectedCheckoutDate > v.admissionDate, {
    message: 'Check-out date must be after the joining date',
    path: ['expectedCheckoutDate'],
  });
export type UpdateInviteInput = z.infer<typeof updateInviteSchema>;

export const documentKindQuerySchema = z.object({
  kind: z.enum(STUDENT_DOCUMENT_KINDS, { message: 'Say which paper this is' }),
});

/** What the tenant sends from the website: the OTP and their details. The phone is the invite's. */
export const submitInviteSchema = z.object({
  code: otpCodeSchema,
  student: studentProfileSchema.omit({ phone: true }),
});
export type SubmitInviteInput = z.infer<typeof submitInviteSchema>;

/** Sends an admission link on WhatsApp. The link's code proves the sender made it just now. */
export const sendInviteWhatsAppSchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{20,100}$/, 'Not a valid link'),
});
