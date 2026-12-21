import {
  addDaysISO,
  BILLING_CYCLE_MONTHS,
  type BillingCycle,
  type ChargeCategory,
  type InvoiceKind,
  type ManualChargeCategory,
  type StayStatus,
} from '@atlease/shared';
import type { ClientSession, Types } from 'mongoose';
import { addMonths, daysBetween, endOfMonth, prorateFromDate, startOfMonth, withDay } from '../../lib/dates';
import { withTransaction } from '../../lib/db';
import { isDuplicateKeyError } from '../../lib/ids';
import { logger } from '../../lib/logger';
import { Invoice, type InvoiceDoc } from '../../models/finance';
import { Bed, Hostel } from '../../models/property';
import { Stay, Student, type StayDoc } from '../../models/residents';
import { applyCredit, recalcInvoice } from './ledger';
import { nextDocumentNumber } from './numbering';

export interface InvoiceItem {
  category: ChargeCategory;
  description: string;
  amount: number;
}

interface NewInvoice {
  organizationId: Types.ObjectId;
  hostelId: Types.ObjectId;
  studentId: Types.ObjectId;
  stayId: Types.ObjectId;
  kind: InvoiceKind;
  items: InvoiceItem[];
  issueDate: string;
  dueDate: string;
  periodFrom?: string;
  periodTo?: string;
  createdBy?: Types.ObjectId | string | undefined;
}

export async function createInvoice(data: NewInvoice, session: ClientSession): Promise<InvoiceDoc> {
  const invoice = new Invoice({
    ...data,
    number: await nextDocumentNumber(data.organizationId, 'INV', data.issueDate, session),
    discount: 0,
    waived: 0,
    paid: 0,
    total: 0,
    balance: 0,
  });
  recalcInvoice(invoice);
  await invoice.save({ session });
  return invoice;
}

/** Last day of a billing period that starts on `from` and runs `months` calendar months. */
const periodEnd = (from: string, months: number) => endOfMonth(addMonths(startOfMonth(from), months - 1));

/**
 * Rent plus recurring charges for one period. When `prorate` is set, the first month is charged
 * only for the days left from `from` (used for the joining month).
 */
function periodItems(
  monthlyRent: number,
  recurring: ReadonlyArray<{ category: ManualChargeCategory; description: string; amount: number }>,
  from: string,
  months: number,
  prorate: boolean,
): InvoiceItem[] {
  const forPeriod = (monthly: number) => (prorate ? prorateFromDate(monthly, from) : monthly) + monthly * (months - 1);
  const items: InvoiceItem[] = [
    { category: 'rent', description: 'Hostel rent', amount: forPeriod(monthlyRent) },
    ...recurring.map((r) => ({ category: r.category, description: r.description, amount: forPeriod(r.amount) })),
  ];
  return items.filter((item) => item.amount > 0);
}

export interface AdmissionBilling {
  billingCycle: BillingCycle;
  admissionFee: number;
  recurringCharges: Array<{ category: ManualChargeCategory; description: string; amount: number }>;
}

/**
 * Bills a new stay: a caution money invoice (kept apart because it is refundable) and the first
 * rent invoice from the joining date to the end of the first period, with any admission fee.
 * Sets the stay's billing fields; the caller saves the stay.
 */
export async function createAdmissionInvoices(
  stay: StayDoc,
  options: { prorateFirstMonth: boolean; billing: AdmissionBilling; today: string; createdBy: string },
  session: ClientSession,
): Promise<void> {
  const { billing } = options;
  const admissionDate = stay.admissionDate;
  const base = {
    organizationId: stay.organizationId,
    hostelId: stay.hostelId,
    studentId: stay.studentId,
    stayId: stay._id,
    issueDate: admissionDate,
    // A backdated admission is not overdue the moment it is recorded.
    dueDate: admissionDate > options.today ? admissionDate : options.today,
    createdBy: options.createdBy,
  };

  if (stay.cautionMoney > 0) {
    await createInvoice(
      { ...base, kind: 'caution', items: [{ category: 'caution', description: 'Caution money (refundable)', amount: stay.cautionMoney }] },
      session,
    );
  }

  const months = BILLING_CYCLE_MONTHS[billing.billingCycle];
  const to = periodEnd(admissionDate, months);
  const items = periodItems(stay.monthlyRent, billing.recurringCharges, admissionDate, months, options.prorateFirstMonth);
  if (billing.admissionFee > 0) items.push({ category: 'admission', description: 'Admission fee', amount: billing.admissionFee });
  if (items.length > 0) {
    await createInvoice({ ...base, kind: 'rent', periodFrom: admissionDate, periodTo: to, items }, session);
  }

  stay.billingCycle = billing.billingCycle;
  stay.set('recurringCharges', billing.recurringCharges);
  stay.nextBillingFrom = addDaysISO(to, 1);
}

const scopeFilter = (organizationId?: string) => (organizationId ? { organizationId } : {});

/** Reservations whose date has come become active stays: the bed is now occupied. */
export async function activateDueReservations(today: string, organizationId?: string): Promise<number> {
  const due = await Stay.find({ status: 'reserved', admissionDate: { $lte: today }, ...scopeFilter(organizationId) })
    .select('_id')
    .lean();
  let activated = 0;
  for (const { _id } of due) {
    const changed = await withTransaction(async (session) => {
      const stay = await Stay.findOneAndUpdate(
        { _id, status: 'reserved' },
        { $set: { status: 'active' } },
        { returnDocument: 'after', session },
      );
      if (!stay) return false;
      await Student.updateOne(
        { _id: stay.studentId, currentStayId: stay._id, status: 'reserved' },
        { $set: { status: 'active' } },
        { session },
      );
      await Bed.updateOne({ currentStayId: stay._id, status: 'reserved' }, { $set: { status: 'occupied' } }, { session });
      return true;
    });
    if (changed) activated++;
  }
  return activated;
}

const BILLABLE_STAY_STATUSES: StayStatus[] = ['active', 'notice'];

/**
 * Issues rent invoices for every period that has started. Safe to run any number of times and
 * from several servers at once: each period is billed once (unique index), and missed months
 * are caught up.
 */
export async function generateRentInvoices(today: string, organizationId?: string): Promise<number> {
  const due = await Stay.find({
    status: { $in: BILLABLE_STAY_STATUSES },
    nextBillingFrom: { $lte: today },
    ...scopeFilter(organizationId),
  })
    .select('_id')
    .lean();

  let created = 0;
  for (const { _id } of due) {
    // At most two years of catch-up per run.
    for (let round = 0; round < 24; round++) {
      let billed = false;
      try {
        billed = await withTransaction(async (session) => {
          const stay = await Stay.findById(_id).session(session);
          if (!stay || !BILLABLE_STAY_STATUSES.includes(stay.status) || !stay.nextBillingFrom || stay.nextBillingFrom > today) {
            return false;
          }
          const hostel = await Hostel.findById(stay.hostelId).select('rules').session(session).lean();
          const months = BILLING_CYCLE_MONTHS[stay.billingCycle];
          const from = stay.nextBillingFrom;
          const to = periodEnd(from, months);
          await createInvoice(
            {
              organizationId: stay.organizationId,
              hostelId: stay.hostelId,
              studentId: stay.studentId,
              stayId: stay._id,
              kind: 'rent',
              periodFrom: from,
              periodTo: to,
              issueDate: from,
              dueDate: withDay(from, hostel?.rules?.feeDueDay ?? 5),
              items: periodItems(stay.monthlyRent, stay.recurringCharges, from, months, false),
            },
            session,
          );
          stay.nextBillingFrom = addDaysISO(to, 1);
          await stay.save({ session });
          // Advance payments cover the new invoice straight away.
          await applyCredit(stay.studentId, stay.organizationId, session);
          return true;
        });
      } catch (err) {
        // Another run billed this period at the same moment: read the stay again.
        if (isDuplicateKeyError(err)) continue;
        throw err;
      }
      if (!billed) break;
      created++;
    }
  }
  return created;
}

/**
 * Adds or raises the late fee on unpaid rent and charge invoices past due date + grace period.
 * Flat: once. Per day: amount x days late, never more than the invoice's own charges.
 * Only ever increases, so repeated runs change nothing.
 */
export async function applyLateFees(today: string, organizationId?: string): Promise<number> {
  const hostels = await Hostel.find({
    'rules.lateFee.mode': { $in: ['flat', 'per_day'] },
    'rules.lateFee.amount': { $gt: 0 },
    ...scopeFilter(organizationId),
  })
    .select('rules')
    .lean();

  let updated = 0;
  for (const hostel of hostels) {
    const grace = hostel.rules?.gracePeriodDays ?? 0;
    const mode = hostel.rules?.lateFee?.mode;
    const rate = hostel.rules?.lateFee?.amount ?? 0;
    const lastOnTimeDue = addDaysISO(today, -(grace + 1));
    const late = await Invoice.find({
      hostelId: hostel._id,
      status: 'open',
      kind: { $in: ['rent', 'charge'] },
      dueDate: { $lte: lastOnTimeDue },
    })
      .select('_id dueDate')
      .lean();

    for (const { _id, dueDate } of late) {
      const daysLate = daysBetween(addDaysISO(dueDate, grace), today);
      const changed = await withTransaction(async (session) => {
        const invoice = await Invoice.findById(_id).session(session);
        if (!invoice || invoice.status !== 'open') return false;
        const charges = invoice.items.filter((i) => i.category !== 'late_fee').reduce((sum, i) => sum + i.amount, 0);
        const target = mode === 'flat' ? rate : Math.min(rate * daysLate, charges);
        const existing = invoice.items.find((i) => i.category === 'late_fee');
        const current = existing?.amount ?? 0;
        if (target <= current) return false;
        if (existing) existing.amount = target;
        else invoice.items.push({ category: 'late_fee', description: 'Late fee', amount: target });
        invoice.adjustments.push({ kind: 'late_fee', amount: target - current, at: new Date() });
        recalcInvoice(invoice);
        await invoice.save({ session });
        return true;
      });
      if (changed) updated++;
    }
  }
  return updated;
}

/** All scheduled billing work for a day, in order. Errors are logged so one failure does not stop the rest. */
export async function runBillingJobs(today: string, organizationId?: string) {
  const result = { activated: 0, invoiced: 0, lateFees: 0 };
  try {
    result.activated = await activateDueReservations(today, organizationId);
    result.invoiced = await generateRentInvoices(today, organizationId);
    result.lateFees = await applyLateFees(today, organizationId);
  } catch (err) {
    logger.error({ err }, 'Billing jobs failed');
    throw err;
  }
  return result;
}
