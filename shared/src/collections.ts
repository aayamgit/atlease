import type { StudentStatus } from './constants';

/** A tenant as shown in the Payments lists. */
export interface CollectionTenantDTO {
  id: string;
  name: string;
  phone: string;
  status: StudentStatus;
  bedLabel: string | null;
}

/** A tenant whose bills for the month, and everything before it, are settled. */
export interface MonthPaidItemDTO {
  student: CollectionTenantDTO;
  /** Paid towards this month's bills (an earlier advance included). */
  amount: number;
  /** When the money that settled this month came in (latest payment). */
  paidOn: string | null;
  /** Settled by money paid before the month began. */
  advance: boolean;
}

/** When a rent reminder last went to a tenant, and whether it was the automatic one. */
export interface LastReminderDTO {
  at: string;
  auto: boolean;
}

/** A tenant who still owes money for this month or an earlier one. */
export interface MonthDueItemDTO {
  student: CollectionTenantDTO;
  /** thisMonth + earlier. */
  due: number;
  thisMonth: number;
  /** Left over from earlier months, carried into this one. */
  earlier: number;
  /** What is left per month, oldest first (YYYY-MM). */
  months: { month: string; balance: number }[];
  lastReminder: LastReminderDTO | null;
}

/**
 * Rent and charges month by month. A bill belongs to the month it is for, whenever it is paid:
 * paying October in December clears October. Unpaid bills of earlier months are carried into
 * this month's dues. Deposits are separate (DepositsDTO).
 */
export interface MonthlyCollectionDTO {
  month: string;
  /** This month's bills. */
  billed: number;
  /** Paid towards this month's bills. */
  collected: number;
  /** Still owed for this month and earlier months. */
  pending: number;
  /** The part of `pending` from earlier months. */
  pendingEarlier: number;
  paid: MonthPaidItemDTO[];
  due: MonthDueItemDTO[];
  /** The latest reminder to any tenant now due. */
  lastReminder: LastReminderDTO | null;
}

export interface DepositItemDTO {
  student: CollectionTenantDTO;
  amount: number;
}

/** Caution money: held now, still to collect, and owed back to tenants who have left. */
export interface DepositsDTO {
  held: number;
  pending: number;
  toRefund: number;
  heldList: DepositItemDTO[];
  pendingList: DepositItemDTO[];
  refundList: DepositItemDTO[];
}

/** What happened when rent reminders were sent. */
export interface ReminderResultDTO {
  /** Tenants who owe money and got a reminder (a link was made for each). */
  tenants: number;
  sms: { sent: number; failed: number; skipped: number };
  /** False while reminder SMS has no DLT template: SMS is skipped. */
  smsReady: boolean;
  whatsapp: { sent: number; failed: number; skipped: number };
  /** False while WhatsApp is not set up on the server. */
  whatsappReady: boolean;
  push: { sent: number; enabled: boolean };
}
