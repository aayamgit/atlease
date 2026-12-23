import { z } from 'zod';
import { objectIdSchema } from './schemas/common';

/* ------------------------------- complaints -------------------------------- */

export const COMPLAINT_CATEGORIES = ['room', 'mess', 'cleaning', 'electricity', 'water', 'wifi', 'security', 'other'] as const;
export type ComplaintCategory = (typeof COMPLAINT_CATEGORIES)[number];
export const COMPLAINT_CATEGORY_LABELS: Record<ComplaintCategory, string> = {
  room: 'Room',
  mess: 'Mess / food',
  cleaning: 'Cleaning',
  electricity: 'Electricity',
  water: 'Water',
  wifi: 'Wi-Fi',
  security: 'Security',
  other: 'Other',
};

export const COMPLAINT_STATUSES = ['open', 'resolved'] as const;
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number];

/** A tenant raises a complaint to the owner or a staff member they choose. */
export const createComplaintSchema = z.object({
  assigneeId: objectIdSchema,
  category: z.enum(COMPLAINT_CATEGORIES, { message: 'Choose what it is about' }),
  text: z.string().trim().min(3, 'Write what the problem is').max(1000),
});
export type CreateComplaintInput = z.infer<typeof createComplaintSchema>;

/** One message in a complaint's conversation. */
export const complaintMessageSchema = z.object({
  text: z.string().trim().min(1, 'Write a message').max(1000),
});

export const complaintListQuerySchema = z.object({
  status: z.enum(COMPLAINT_STATUSES).optional(),
});

/** Someone a tenant can send a complaint to: the owner or a staff member of their hostel. */
export interface ComplaintPersonDTO {
  /** Membership id. */
  id: string;
  name: string;
  /** "Owner", "Hostel warden", "Manager"… */
  title: string;
}

export interface ComplaintMessageDTO {
  id: string;
  from: 'tenant' | 'staff';
  authorName: string;
  text: string;
  at: string;
  /** Written by the person viewing. */
  mine: boolean;
}

export interface ComplaintDTO {
  id: string;
  category: ComplaintCategory;
  status: ComplaintStatus;
  hostel: { id: string; name: string };
  tenant: { id: string; name: string; bedLabel: string | null };
  assignee: ComplaintPersonDTO;
  lastMessage: { text: string; at: string; from: 'tenant' | 'staff' };
  messageCount: number;
  createdAt: string;
  resolvedAt: string | null;
}

export interface ComplaintDetailDTO extends ComplaintDTO {
  messages: ComplaintMessageDTO[];
}

/* ------------------------------ notifications ------------------------------ */

/** Something that happened for this user: shown in the app's notification list (and pushed). */
export interface NotificationDTO {
  id: string;
  title: string;
  body: string;
  /** e.g. "complaint", "payment_received", "rent_due", "admission". */
  kind: string;
  /** Where it leads, e.g. { complaintId } or { studentId }. */
  data: Record<string, string>;
  read: boolean;
  createdAt: string;
}

export interface NotificationsDTO {
  items: NotificationDTO[];
  unread: number;
}
