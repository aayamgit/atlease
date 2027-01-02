import { z } from 'zod';
import {
  BILLING_CYCLES,
  GATEWAY_ENVIRONMENTS,
  MANUAL_CHARGE_CATEGORIES,
  OFFLINE_PAYMENT_MODES,
  PAYMENT_MODES,
} from '../constants';
import { isoDateSchema, objectIdSchema, otpCodeSchema, paginationSchema, paiseSchema } from './common';

const reasonSchema = z.string().trim().min(3, 'Give a reason (3+ characters)').max(300);
const positivePaise = paiseSchema.refine((v) => v > 0, 'Amount must be more than zero');

export const recurringChargeSchema = z.object({
  category: z.enum(MANUAL_CHARGE_CATEGORIES),
  description: z.string().trim().min(2).max(80),
  /** Per month, in paise. Billed with every rent invoice. */
  amount: positivePaise,
});

export const billingSetupSchema = z.object({
  billingCycle: z.enum(BILLING_CYCLES).default('monthly'),
  /** One-time admission fee, added to the first invoice. */
  admissionFee: paiseSchema.default(0),
  recurringCharges: z.array(recurringChargeSchema).max(10).default([]),
});

export const collectPaymentSchema = z.object({
  amount: positivePaise,
  mode: z.enum(OFFLINE_PAYMENT_MODES),
  /** UTR, cheque number, POS slip... */
  reference: z.string().trim().max(60).optional(),
  /** Who got the money when it did not come to the hostel's own account: a name, UPI number, or the name on a cheque. */
  paidTo: z.string().trim().max(100).optional(),
  /** Day the money was received. Defaults to today; cannot be in the future. */
  paidOn: isoDateSchema.optional(),
  remarks: z.string().trim().max(300).optional(),
  /** Pay these invoices first, in this order. Without it the oldest dues are paid first. */
  invoiceIds: z.array(objectIdSchema).max(50).optional(),
});
export type CollectPaymentInput = z.infer<typeof collectPaymentSchema>;

/**
 * Cash handed to someone (owner or staff). Unless it is the person recording it, it only counts
 * once they confirm with the OTP sent to their phone.
 */
export const cashRequestSchema = z.object({
  amount: positivePaise,
  /** Membership of the person who has the cash. */
  collectorId: objectIdSchema,
});
export type CashRequestInput = z.infer<typeof cashRequestSchema>;

export const cashConfirmSchema = z.object({
  amount: positivePaise,
  collectorId: objectIdSchema,
  /** From the cash request; not needed when the cash is with the person recording it. */
  confirmationId: objectIdSchema.optional(),
  otp: otpCodeSchema.optional(),
});
export type CashConfirmInput = z.infer<typeof cashConfirmSchema>;

/** From the Other payment's request; the OTP went to the owner and confirms exactly those details. */
export const otherPaymentConfirmSchema = z.object({ confirmationId: objectIdSchema, otp: otpCodeSchema });
export type OtherPaymentConfirmInput = z.infer<typeof otherPaymentConfirmSchema>;

export const chargeItemSchema = z.object({
  category: z.enum(MANUAL_CHARGE_CATEGORIES),
  description: z.string().trim().min(2).max(120),
  amount: positivePaise,
});

export const createChargeSchema = z.object({
  items: z.array(chargeItemSchema).min(1).max(20),
  dueDate: isoDateSchema,
});
export type CreateChargeInput = z.infer<typeof createChargeSchema>;

export const discountSchema = z.object({ amount: positivePaise, reason: reasonSchema });
export const reasonOnlySchema = z.object({ reason: reasonSchema });

export const gatewayConfigSchema = z.object({
  environment: z.enum(GATEWAY_ENVIRONMENTS),
  appId: z.string().trim().min(5).max(100),
  secretKey: z.string().trim().min(10).max(200),
});
export type GatewayConfigInput = z.infer<typeof gatewayConfigSchema>;

export const createGatewayOrderSchema = z.object({
  /** Invoices to pay. Without it every open invoice is paid. */
  invoiceIds: z.array(objectIdSchema).min(1).max(50).optional(),
});

export const collectionsQuerySchema = z.object({
  hostelId: objectIdSchema.optional(),
  /** "YYYY-MM"; defaults to the current month. */
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM')
    .optional(),
});

export const duesQuerySchema = paginationSchema.extend({
  hostelId: objectIdSchema.optional(),
  q: z.string().trim().max(80).optional(),
  overdueOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export const paymentsQuerySchema = paginationSchema.extend({
  hostelId: objectIdSchema.optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  mode: z.enum(PAYMENT_MODES).optional(),
});

/** Ways a rent reminder can go. */
export const REMINDER_CHANNELS = ['whatsapp', 'sms', 'push'] as const;
export type ReminderChannel = (typeof REMINDER_CHANNELS)[number];

/** Send rent reminders with a payment link to tenants who owe money (all of them, or the ones chosen). */
export const sendRemindersSchema = z.object({
  hostelId: objectIdSchema.optional(),
  channels: z.array(z.enum(REMINDER_CHANNELS)).min(1, 'Choose WhatsApp, SMS or notification'),
  studentIds: z.array(objectIdSchema).min(1).max(500).optional(),
});
export type SendRemindersInput = z.infer<typeof sendRemindersSchema>;
