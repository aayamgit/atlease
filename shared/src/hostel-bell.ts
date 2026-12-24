import { z } from 'zod';
import { objectIdSchema } from './schemas/common';

/* ------------------------------- Hostel Bell ------------------------------- */
// The warden in the office rings a tenant (or a floor, or everyone): their phone rings loudly
// even on silent, and they answer Coming / OK / Not available.

export const BELL_KINDS = ['visitor', 'parcel', 'meal', 'office', 'custom'] as const;
export type BellKind = (typeof BELL_KINDS)[number];
export const BELL_KIND_LABELS: Record<BellKind, string> = {
  visitor: 'Visitor waiting',
  parcel: 'Parcel received',
  meal: 'Food is ready',
  office: 'Come to the office',
  custom: 'Message',
};

export const BELL_REPLIES = ['coming', 'ok', 'busy'] as const;
export type BellReply = (typeof BELL_REPLIES)[number];
export const BELL_REPLY_LABELS: Record<BellReply, string> = {
  coming: 'Coming',
  ok: 'OK',
  busy: 'Not available',
};

/** Rings the chosen tenants of one hostel, everyone on one floor, or all of its tenants. */
export const ringBellSchema = z
  .object({
    hostelId: objectIdSchema,
    kind: z.enum(BELL_KINDS),
    message: z.string().trim().max(120).optional(),
    studentIds: z.array(objectIdSchema).min(1).max(500).optional(),
    floorId: objectIdSchema.optional(),
  })
  .refine((v) => v.kind !== 'custom' || (v.message ?? '').length > 0, { message: 'Write the message', path: ['message'] });
export type RingBellInput = z.infer<typeof ringBellSchema>;

export const bellReplySchema = z.object({ reply: z.enum(BELL_REPLIES) });

export interface BellRecipientDTO {
  studentId: string;
  name: string;
  bedLabel: string | null;
  /** False when the tenant has not installed the app or allowed notifications: their phone did not ring. */
  rang: boolean;
  reply: BellReply | null;
  repliedAt: string | null;
}

/** A ring as the staff see it: who was rung and who answered. */
export interface BellCallDTO {
  id: string;
  hostel: { id: string; name: string };
  kind: BellKind;
  title: string;
  message: string | null;
  fromName: string;
  createdAt: string;
  recipients: BellRecipientDTO[];
}

/** A ring as the tenant sees it. */
export interface MyBellCallDTO {
  id: string;
  kind: BellKind;
  title: string;
  message: string | null;
  fromName: string;
  hostelName: string;
  createdAt: string;
  reply: BellReply | null;
}

export interface RingResultDTO {
  call: BellCallDTO;
  /** Tenants whose phone was rung. */
  rang: number;
  /** Tenants without the app on their phone. */
  noApp: number;
  pushEnabled: boolean;
}
