import { z } from 'zod';

/*
 * Paying straight to the hostel's own UPI ID. No gateway sits in between, so nothing tells us the
 * money arrived: the tenant says they paid, and the owner approves after seeing it in the bank.
 */

/** The UPI ID inside a payment QR's text, e.g. "upi://pay?pa=name@okaxis&pn=...". */
export const upiQrVpa = (qr: string): string | null => /^upi:\/\/pay\?(?:[^#\s]*&)?pa=([^&#\s]+)/i.exec(qr)?.[1]?.replace(/%40/g, '@') ?? null;

export const upiDirectSchema = z.object({
  vpa: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9._-]{2,100}@[a-zA-Z][a-zA-Z0-9]{1,40}$/, 'Enter a UPI ID like name@okhdfcbank'),
  /** The name UPI apps show for this ID. */
  payeeName: z
    .string()
    .trim()
    .min(2, 'Enter the account holder’s name')
    .max(60)
    .regex(/^[\p{L}\p{M}\p{N} .,'()-]+$/u, 'Use letters and numbers only'),
  /** The text inside the hostel's own payment QR, exactly as their UPI app made it. Empty for no QR. */
  qr: z
    .string()
    .trim()
    .max(600)
    .regex(/^(upi:\/\/pay\?\S+)?$/i, 'The QR text starts with upi://pay?')
    .optional(),
  /** A mobile number that takes UPI payments; tenants are asked to pay to it first. Empty for none. */
  phone: z
    .string()
    .trim()
    .regex(/^([6-9]\d{9})?$/, 'Enter a 10-digit mobile number')
    .optional(),
  enabled: z.boolean(),
}).refine((v) => !v.qr || upiQrVpa(v.qr)?.toLowerCase() === v.vpa.toLowerCase(), {
  message: 'This QR is for a different UPI ID',
  path: ['qr'],
});
export type UpiDirectInput = z.infer<typeof upiDirectSchema>;

export const UPI_CLAIM_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const;
export type UpiClaimStatus = (typeof UPI_CLAIM_STATUSES)[number];

/** How a tenant pays by UPI, on their payment page. */
export interface UpiDirectDTO {
  vpa: string;
  payeeName: string;
  /** Goes with the payment so the owner can tell whose it is, e.g. "Juhi 407". */
  note: string;
  /** Pay to this mobile number, when the hostel has one; else to the UPI ID. */
  phone: string | null;
  /** A Cashfree link the owner made by hand for this tenant. Its amount is fixed on Cashfree's side. */
  payUrl: string | null;
  /** The text for the hostel's QR, when it has one. */
  qr: string | null;
}

/** The tenant's own latest "I have paid". */
export interface UpiClaimStateDTO {
  status: 'pending' | 'rejected';
  amount: number;
  createdAt: string;
  hasScreenshot: boolean;
}

/** A payment waiting for the owner. */
export interface UpiClaimDTO {
  id: string;
  studentId: string;
  studentName: string;
  phone: string;
  hostelName: string;
  bedLabel: string | null;
  note: string;
  amount: number;
  /** What the tenant owes right now; less than the amount when some of it was paid another way. */
  outstanding: number;
  hasScreenshot: boolean;
  createdAt: string;
}
