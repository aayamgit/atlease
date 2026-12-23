/** Payments page: rent and charges month by month, and caution deposits on their own. */
import type {
  CollectionTenantDTO,
  DepositItemDTO,
  DepositsDTO,
  MonthDueItemDTO,
  MonthlyCollectionDTO,
  MonthPaidItemDTO,
} from '@atlease/shared';
import type { Types } from 'mongoose';
import type { MembershipContext } from '../../lib/auth-context';
import { idOf } from '../../lib/ids';
import { CautionEntry, Invoice, Payment } from '../../models/finance';
import { ReminderLog } from '../../models/reminders';
import { Bed } from '../../models/property';
import { Student } from '../../models/residents';
import { financeScope } from './queries';

/** Name, number, status and bed for each tenant id. */
async function tenantsById(ids: Types.ObjectId[]): Promise<Map<string, CollectionTenantDTO>> {
  const students = await Student.find({ _id: { $in: ids } })
    .select('name phone status currentBedId')
    .lean();
  const beds = await Bed.find({ _id: { $in: students.flatMap((s) => (s.currentBedId ? [s.currentBedId] : [])) } })
    .select('label')
    .lean();
  const bedLabel = new Map(beds.map((b) => [idOf(b._id), b.label]));
  return new Map(
    students.map((s) => [
      idOf(s._id),
      {
        id: idOf(s._id),
        name: s.name,
        phone: s.phone,
        status: s.status,
        bedLabel: s.currentBedId ? (bedLabel.get(idOf(s.currentBedId)) ?? null) : null,
      },
    ]),
  );
}

const byName = <T extends { student: CollectionTenantDTO }>(a: T, b: T) => a.student.name.localeCompare(b.student.name);

type BillRow = {
  _id: Types.ObjectId;
  studentId: Types.ObjectId;
  month: string;
  status: string;
  paid: number;
  balance: number;
};

/**
 * One month of rent and charges. A bill's month is the period it is for (rent) or the day it was
 * made (charges). Paying in December for October clears October; advance credit settles a month as
 * soon as its bill is made. Earlier unpaid bills are carried into this month's dues.
 */
export async function getMonthlyCollection(
  m: MembershipContext,
  query: { month: string; hostelId?: string | undefined },
): Promise<MonthlyCollectionDTO> {
  const scope = financeScope(m, query.hostelId);
  const { month } = query;

  const bills = await Invoice.aggregate<BillRow>([
    { $match: { ...scope, kind: { $in: ['rent', 'charge'] }, status: { $ne: 'void' } } },
    { $addFields: { month: { $substrCP: [{ $ifNull: ['$periodFrom', '$issueDate'] }, 0, 7] } } },
    { $match: { $or: [{ month }, { month: { $lt: month }, status: 'open', balance: { $gt: 0 } }] } },
    { $project: { studentId: 1, month: 1, status: 1, paid: 1, balance: 1 } },
  ]);

  const thisMonth = bills.filter((b) => b.month === month);
  // When the money that settled this month's bills came in.
  const payments = await Payment.find({
    ...scope,
    status: 'success',
    'allocations.invoiceId': { $in: thisMonth.map((b) => b._id) },
  })
    .select('studentId paidAt')
    .lean();
  const lastPaid = new Map<string, Date>();
  for (const p of payments) {
    const key = idOf(p.studentId);
    const seen = lastPaid.get(key);
    if (!seen || p.paidAt > seen) lastPaid.set(key, p.paidAt);
  }

  const perStudent = new Map<string, { id: Types.ObjectId; billed: boolean; paid: number; due: number; earlier: Map<string, number> }>();
  for (const b of bills) {
    const key = idOf(b.studentId);
    const row = perStudent.get(key) ?? { id: b.studentId, billed: false, paid: 0, due: 0, earlier: new Map<string, number>() };
    if (b.month === month) {
      row.billed = true;
      row.paid += b.paid;
      row.due += b.balance;
    } else {
      row.earlier.set(b.month, (row.earlier.get(b.month) ?? 0) + b.balance);
    }
    perStudent.set(key, row);
  }

  const [tenants, reminders] = await Promise.all([
    tenantsById([...perStudent.values()].map((r) => r.id)),
    // The latest reminder to each of these tenants, so nobody is reminded twice by mistake.
    ReminderLog.aggregate<{ _id: Types.ObjectId; at: Date; auto: boolean }>([
      { $match: { organizationId: scope.organizationId, studentId: { $in: [...perStudent.values()].map((r) => r.id) } } },
      { $sort: { createdAt: -1 } },
      { $group: { _id: '$studentId', at: { $first: '$createdAt' }, auto: { $first: '$auto' } } },
    ]),
  ]);
  const lastReminder = new Map(reminders.map((r) => [idOf(r._id), { at: r.at.toISOString(), auto: r.auto }]));
  const monthStart = new Date(`${month}-01T00:00:00+05:30`);
  const paid: MonthPaidItemDTO[] = [];
  const due: MonthDueItemDTO[] = [];
  for (const [key, row] of perStudent) {
    const student = tenants.get(key);
    if (!student) continue;
    const earlier = [...row.earlier.values()].reduce((sum, v) => sum + v, 0);
    if (row.due + earlier > 0) {
      const months = [...row.earlier.entries()].map(([mo, balance]) => ({ month: mo, balance }));
      if (row.due > 0) months.push({ month, balance: row.due });
      months.sort((a, b) => a.month.localeCompare(b.month));
      due.push({ student, due: row.due + earlier, thisMonth: row.due, earlier, months, lastReminder: lastReminder.get(key) ?? null });
    } else if (row.billed) {
      const paidOn = lastPaid.get(key) ?? null;
      paid.push({ student, amount: row.paid, paidOn: paidOn?.toISOString() ?? null, advance: paidOn !== null && paidOn < monthStart });
    }
  }

  return {
    month,
    billed: thisMonth.reduce((sum, b) => sum + b.paid + b.balance, 0),
    collected: thisMonth.reduce((sum, b) => sum + b.paid, 0),
    pending: due.reduce((sum, d) => sum + d.due, 0),
    pendingEarlier: due.reduce((sum, d) => sum + d.earlier, 0),
    paid: paid.sort(byName),
    due: due.sort((a, b) => b.due - a.due || byName(a, b)),
    lastReminder: due.reduce<MonthlyCollectionDTO['lastReminder']>(
      (latest, d) => (d.lastReminder && (!latest || d.lastReminder.at > latest.at) ? d.lastReminder : latest),
      null,
    ),
  };
}

/** Caution money held, still to collect, and owed back to tenants who have checked out. */
export async function getDeposits(m: MembershipContext, query: { hostelId?: string | undefined }): Promise<DepositsDTO> {
  const scope = financeScope(m, query.hostelId);
  const [heldRows, pendingRows] = await Promise.all([
    CautionEntry.aggregate<{ _id: Types.ObjectId; held: number }>([
      { $match: scope },
      {
        $group: {
          _id: '$studentId',
          held: { $sum: { $cond: [{ $eq: ['$kind', 'collected'] }, '$amount', { $multiply: ['$amount', -1] }] } },
        },
      },
      { $match: { held: { $gt: 0 } } },
    ]),
    Invoice.aggregate<{ _id: Types.ObjectId; pending: number }>([
      { $match: { ...scope, kind: 'caution', status: 'open', balance: { $gt: 0 } } },
      { $group: { _id: '$studentId', pending: { $sum: '$balance' } } },
    ]),
  ]);

  const tenants = await tenantsById([...heldRows.map((r) => r._id), ...pendingRows.map((r) => r._id)]);
  const heldList: DepositItemDTO[] = [];
  const refundList: DepositItemDTO[] = [];
  for (const r of heldRows) {
    const student = tenants.get(idOf(r._id));
    if (!student) continue;
    // Someone who has left and still has money with the hostel is owed a refund.
    (student.status === 'checked_out' ? refundList : heldList).push({ student, amount: r.held });
  }
  const pendingList: DepositItemDTO[] = pendingRows.flatMap((r) => {
    const student = tenants.get(idOf(r._id));
    return student && student.status !== 'checked_out' ? [{ student, amount: r.pending }] : [];
  });
  const sum = (list: DepositItemDTO[]) => list.reduce((total, i) => total + i.amount, 0);
  return {
    held: sum(heldList),
    pending: sum(pendingList),
    toRefund: sum(refundList),
    heldList: heldList.sort(byName),
    pendingList: pendingList.sort(byName),
    refundList: refundList.sort(byName),
  };
}
