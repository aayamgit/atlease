/**
 * Rent reminders with a payment link. The link opens the public payment page (cash with the
 * collector's OTP, or online). Sent by hand from the Payments screen, and automatically every
 * morning from the 1st to the 8th of the month to tenants who still owe money.
 */
import { todayISO, type ReminderResultDTO, type SendRemindersInput, type StudentStatus } from '@atlease/shared';
import type { Types } from 'mongoose';
import { env } from '../../config/env';
import { loadMembershipContext, type MembershipContext } from '../../lib/auth-context';
import { randomToken, sha256 } from '../../lib/crypto';
import { endOfMonth } from '../../lib/dates';
import { AppError } from '../../lib/errors';
import { idOf, isDuplicateKeyError, toObjectId } from '../../lib/ids';
import { logger } from '../../lib/logger';
import { Membership, Organization } from '../../models/identity';
import { Invoice } from '../../models/finance';
import { Hostel } from '../../models/property';
import { PaymentLink, ReminderLog } from '../../models/reminders';
import { Student } from '../../models/residents';
import { getSmsProvider } from '../auth/sms';
import type { PayContext } from '../billing/payment-page';
import { financeScope } from '../billing/queries';
import { notify } from '../notifications/notify';
import { sendWhatsAppTemplate, whatsappReady } from '../notifications/whatsapp';

/** A reminder's link works this long. */
const LINK_DAYS = 15;
/** Automatic reminders: these days of the month, from this hour (India time). */
const AUTO_LAST_DAY = 8;
const AUTO_FROM_HOUR = 9;
/** Tenants still living in the hostel. */
const REMINDED_STATUSES: StudentStatus[] = ['active', 'on_leave', 'notice'];

export const payLinkUrl = (token: string) => `${env.PUBLIC_WEB_URL.replace(/\/$/, '')}/pay/${token}`;

/** Opens a payment link: the tenant, their hostel and who it acts for. */
export async function resolvePayLink(token: string): Promise<PayContext> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw new AppError(404, 'NOT_FOUND', 'Payment link not found');
  const link = await PaymentLink.findOne({ tokenHash: sha256(token) }).lean();
  if (!link || link.expiresAt.getTime() < Date.now()) {
    throw new AppError(410, 'PAYMENT_LINK_EXPIRED', 'This payment link has expired. Please ask your hostel for a new one.');
  }
  const m = await loadMembershipContext(idOf(link.membershipId), idOf(link.createdBy));
  if (!m) throw new AppError(410, 'PAYMENT_LINK_EXPIRED', 'This link is no longer valid. Please pay at the hostel.');
  return { m, actor: idOf(link.createdBy), studentId: idOf(link.studentId), hostelId: idOf(link.hostelId) };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = (ym: string, full: boolean) => `${(full ? FULL_MONTHS : MONTHS)[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

/** "January 2027" for one month, "Nov 2026 to Jan 2027" for several (fits a 30-character SMS variable). */
export function monthsLabel(months: string[]): string {
  const sorted = [...months].sort();
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (!first || !last) return '';
  return first === last ? monthName(first, true) : `${monthName(first, false)} to ${monthName(last, false)}`;
}

const rupees = (paise: number) => (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });

/**
 * Sends a reminder with a fresh payment link to every tenant who owes rent or charges for this
 * month or earlier (or only `studentIds`). With `auto`, a tenant already reminded today is skipped.
 */
export async function sendReminders(
  m: MembershipContext,
  actorUserId: string,
  input: SendRemindersInput,
  options: { auto?: boolean; today?: string } = {},
): Promise<ReminderResultDTO> {
  const today = options.today ?? todayISO();
  const scope = financeScope(m, input.hostelId);
  const owing = await Invoice.aggregate<{ _id: Types.ObjectId; due: number; months: string[] }>([
    {
      $match: {
        ...scope,
        kind: { $in: ['rent', 'charge'] },
        status: 'open',
        balance: { $gt: 0 },
        ...(input.studentIds ? { studentId: { $in: input.studentIds.map((id) => toObjectId(id)) } } : {}),
      },
    },
    { $addFields: { day: { $ifNull: ['$periodFrom', '$issueDate'] } } },
    // Bills for this month and earlier; next month's are not due yet.
    { $match: { day: { $lte: endOfMonth(today) } } },
    { $group: { _id: '$studentId', due: { $sum: '$balance' }, months: { $addToSet: { $substrCP: ['$day', 0, 7] } } } },
  ]);
  const dueBy = new Map(owing.map((r) => [idOf(r._id), r]));

  const students = await Student.find({
    _id: { $in: owing.map((r) => r._id) },
    status: { $in: REMINDED_STATUSES },
    ...(options.auto ? { autoRemindersPaused: { $ne: true } } : {}),
  })
    .select('name phone hostelId')
    .lean();
  const [hostels, logins] = await Promise.all([
    Hostel.find({ _id: { $in: students.flatMap((s) => (s.hostelId ? [s.hostelId] : [])) } }).select('name').lean(),
    Membership.find({ organizationId: m.organizationId, role: 'student', status: 'active', studentId: { $in: students.map((s) => s._id) } })
      .select('userId studentId')
      .lean(),
  ]);
  const hostelName = new Map(hostels.map((h) => [idOf(h._id), h.name]));
  const userOf = new Map(logins.map((l) => [idOf(l.studentId!), idOf(l.userId)]));

  const sms = getSmsProvider();
  const wantSms = input.channels.includes('sms');
  const wantWhatsApp = input.channels.includes('whatsapp');
  const waReady = whatsappReady();
  const wantPush = input.channels.includes('push');
  const result: ReminderResultDTO = {
    tenants: 0,
    sms: { sent: 0, failed: 0, skipped: 0 },
    smsReady: sms.canSendReminders,
    whatsapp: { sent: 0, failed: 0, skipped: 0 },
    whatsappReady: waReady,
    push: { sent: 0, enabled: true },
  };

  for (const student of students) {
    if (!student.hostelId) continue;
    const owed = dueBy.get(idOf(student._id));
    const due = owed?.due ?? 0;
    const month = monthsLabel(owed?.months ?? []);
    // The automatic run claims the day for this tenant first, so a second server skips them.
    let log = null;
    if (options.auto) {
      try {
        log = await ReminderLog.create({ organizationId: m.organizationId, studentId: student._id, date: today, auto: true, amount: due, sms: 'skipped' });
      } catch (err) {
        if (isDuplicateKeyError(err)) continue;
        throw err;
      }
    }

    // 16 bytes = 22 characters: short enough for one DLT SMS variable (30 max), still unguessable.
    const token = randomToken(16);
    await PaymentLink.create({
      organizationId: m.organizationId,
      hostelId: student.hostelId,
      studentId: student._id,
      tokenHash: sha256(token),
      membershipId: m.id,
      createdBy: actorUserId,
      expiresAt: new Date(Date.now() + LINK_DAYS * 86_400_000),
    });
    const link = payLinkUrl(token);
    const hostel = hostelName.get(idOf(student.hostelId)) ?? 'your hostel';
    const firstName = student.name.trim().split(/\s+/)[0] ?? student.name;
    result.tenants++;

    let waState: 'sent' | 'failed' | 'skipped' = 'skipped';
    if (wantWhatsApp && waReady) {
      try {
        await sendWhatsAppTemplate(student.phone, {
          name: env.WHATSAPP_REMINDER_TEMPLATE,
          body: [firstName, hostel, month, rupees(due)],
          button: token,
        });
        waState = 'sent';
      } catch (err) {
        logger.warn({ err, studentId: idOf(student._id) }, 'Reminder WhatsApp failed');
        waState = 'failed';
      }
    }
    result.whatsapp[waState]++;

    let smsState: 'sent' | 'failed' | 'skipped' = 'skipped';
    if (wantSms && sms.canSendReminders) {
      try {
        await sms.sendReminder(student.phone, { name: firstName, amount: rupees(due), month, hostel, link });
        smsState = 'sent';
      } catch (err) {
        logger.warn({ err, studentId: idOf(student._id) }, 'Reminder SMS failed');
        smsState = 'failed';
      }
    }
    result.sms[smsState]++;

    let pushed = 0;
    const userId = userOf.get(idOf(student._id));
    if (wantPush && userId) {
      const push = await notify([userId], {
        title: 'Rent due',
        body: `Rs ${rupees(due)} for ${month} is due at ${hostel}. Tap to pay by cash or online.`,
        kind: 'rent_due',
        data: { url: link },
        organizationId: m.organizationId,
      });
      pushed = push.sent;
      result.push.sent += push.sent;
      if (!push.enabled) result.push.enabled = false;
    }

    const fields = { amount: due, sms: smsState, whatsapp: waState, push: pushed };
    if (log) await ReminderLog.updateOne({ _id: log._id }, { $set: fields });
    else {
      await ReminderLog.create({ organizationId: m.organizationId, studentId: student._id, date: today, auto: false, sentBy: actorUserId, ...fields });
      // The hostel has now asked for rent itself, so the morning reminders may follow from here on.
      await Student.updateOne({ _id: student._id, autoRemindersPaused: true }, { $set: { autoRemindersPaused: false } });
    }
  }
  return result;
}

/** The current hour in India, 0-23. */
const istHour = (now = new Date()) =>
  Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).format(now));

/**
 * Every morning from the 1st to the 8th, each business's tenants who owe money get a reminder by
 * WhatsApp, SMS and notification, sent in the owner's name. Safe to run every hour and on several servers.
 */
export async function runAutoReminders(today = todayISO(), hour = istHour()): Promise<number> {
  const day = Number(today.slice(8, 10));
  if (day < 1 || day > AUTO_LAST_DAY || hour < AUTO_FROM_HOUR) return 0;
  let reminded = 0;
  const orgs = await Organization.find({ status: { $in: ['trial', 'active'] } }).select('_id').lean();
  for (const org of orgs) {
    try {
      const owner = await Membership.findOne({ organizationId: org._id, role: 'owner', status: 'active' }).select('_id userId').lean();
      if (!owner) continue;
      const m = await loadMembershipContext(idOf(owner._id), idOf(owner.userId));
      if (!m) continue;
      const result = await sendReminders(m, idOf(owner.userId), { channels: ['whatsapp', 'sms', 'push'] }, { auto: true, today });
      reminded += result.tenants;
    } catch (err) {
      logger.error({ err, organizationId: idOf(org._id) }, 'Automatic rent reminders failed');
    }
  }
  if (reminded) logger.info({ reminded, today }, 'Automatic rent reminders sent');
  return reminded;
}
