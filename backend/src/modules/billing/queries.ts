import {
  addDaysISO,
  formatINR,
  todayISO,
  type CollectionsSummaryDTO,
  type DuesItemDTO,
  type InvoiceDTO,
  type PaginatedResponse,
  type PaymentMode,
  type ReceiptDTO,
  type StudentAccountDTO,
} from '@atlease/shared';
import { randomBytes } from 'node:crypto';
import type { Types } from 'mongoose';
import { env } from '../../config/env';
import { canAccessHostel, type MembershipContext } from '../../lib/auth-context';
import { daysBetween, endOfMonth, istDayStart } from '../../lib/dates';
import { notFound } from '../../lib/errors';
import { idOf, toObjectId } from '../../lib/ids';
import { User } from '../../models/identity';
import { CautionEntry, GatewayConfig, Invoice, Payment, type InvoiceRecord, type PaymentRecord } from '../../models/finance';
import { Bed, Hostel } from '../../models/property';
import { Student } from '../../models/residents';

/* ---------------------------------- helpers -------------------------------- */

/** Grace days per hostel, used to decide when an unpaid invoice is overdue. */
async function graceByHostel(hostelIds: Types.ObjectId[]): Promise<Map<string, number>> {
  const hostels = await Hostel.find({ _id: { $in: hostelIds } }).select('rules.gracePeriodDays').lean();
  return new Map(hostels.map((h) => [idOf(h._id), h.rules?.gracePeriodDays ?? 0]));
}

export function isOverdue(invoice: { status: string; balance: number; dueDate: string }, grace: number, today: string): boolean {
  return invoice.status === 'open' && invoice.balance > 0 && addDaysISO(invoice.dueDate, grace) < today;
}

const ADJUSTMENT_LABEL = { discount: 'Discount', waiver: 'Waived', void: 'Cancelled', late_fee: 'Late fee added' } as const;

export function toInvoiceDTO(invoice: InvoiceRecord, grace: number, today: string): InvoiceDTO {
  return {
    id: idOf(invoice._id),
    number: invoice.number,
    kind: invoice.kind,
    status: invoice.status,
    studentId: idOf(invoice.studentId),
    hostelId: idOf(invoice.hostelId),
    periodFrom: invoice.periodFrom ?? null,
    periodTo: invoice.periodTo ?? null,
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate,
    items: invoice.items.map((i) => ({ category: i.category, description: i.description, amount: i.amount })),
    total: invoice.total,
    discount: invoice.discount,
    waived: invoice.waived,
    paid: invoice.paid,
    balance: invoice.balance,
    overdue: isOverdue(invoice, grace, today),
    notes: invoice.adjustments.map(
      (a) => `${ADJUSTMENT_LABEL[a.kind]}: ${formatINR(a.amount)}${a.reason ? ` (${a.reason})` : ''}`,
    ),
    createdAt: invoice.createdAt.toISOString(),
  };
}

/** Builds receipts with invoice numbers, student names and collector names filled in. */
async function toReceiptDTOs(payments: PaymentRecord[]): Promise<ReceiptDTO[]> {
  const invoiceIds = payments.flatMap((p) => p.allocations.map((a) => a.invoiceId));
  const userIds = payments.flatMap((p) => (p.collectedBy ? [p.collectedBy] : []));
  const [invoices, students, users] = await Promise.all([
    invoiceIds.length ? Invoice.find({ _id: { $in: invoiceIds } }).select('number').lean() : [],
    Student.find({ _id: { $in: payments.map((p) => p.studentId) } }).select('name').lean(),
    userIds.length ? User.find({ _id: { $in: userIds } }).select('name').lean() : [],
  ]);
  const numbers = new Map(invoices.map((i) => [idOf(i._id), i.number]));
  const names = new Map(students.map((s) => [idOf(s._id), s.name]));
  const collectors = new Map(users.map((u) => [idOf(u._id), u.name ?? null]));

  return payments.map((p) => ({
    id: idOf(p._id),
    receiptNumber: p.receiptNumber,
    studentId: idOf(p.studentId),
    studentName: names.get(idOf(p.studentId)) ?? 'Student',
    hostelId: idOf(p.hostelId),
    amount: p.amount,
    mode: p.mode,
    reference: p.reference ?? null,
    paidTo: p.paidTo ?? null,
    paidAt: p.paidAt.toISOString(),
    collectedBy: p.collectedBy ? { id: idOf(p.collectedBy), name: collectors.get(idOf(p.collectedBy)) ?? null } : null,
    remarks: p.remarks ?? null,
    allocations: p.allocations.map((a) => ({
      invoiceId: idOf(a.invoiceId),
      invoiceNumber: numbers.get(idOf(a.invoiceId)) ?? '',
      amount: a.amount,
    })),
    unallocated: p.unallocated,
    status: p.status,
    voidReason: p.voidInfo?.reason ?? null,
    createdAt: p.createdAt.toISOString(),
    pdfUrl: p.receiptToken ? receiptPdfUrl(p.receiptToken) : null,
  }));
}

/** The website link that serves a receipt's PDF. */
export const receiptPdfUrl = (token: string) => `${env.PUBLIC_WEB_URL.replace(/\/$/, '')}/r/${token}`;

export async function getReceiptDTO(organizationId: string, paymentId: string): Promise<ReceiptDTO> {
  let payment = await Payment.findOne({ _id: paymentId, organizationId }).lean();
  if (!payment) throw notFound('Receipt');
  // Receipts made before PDF links get their secret the first time they are opened.
  if (!payment.receiptToken) {
    payment = await Payment.findOneAndUpdate(
      { _id: payment._id },
      { $set: { receiptToken: randomBytes(12).toString('base64url') } },
      { returnDocument: 'after' },
    ).lean();
    if (!payment) throw notFound('Receipt');
  }
  const [receipt] = await toReceiptDTOs([payment]);
  if (!receipt) throw notFound('Receipt');
  return receipt;
}

export async function getInvoiceDTO(organizationId: string, invoiceId: string): Promise<InvoiceDTO> {
  const invoice = await Invoice.findOne({ _id: invoiceId, organizationId }).lean();
  if (!invoice) throw notFound('Invoice');
  const grace = await graceByHostel([invoice.hostelId]);
  return toInvoiceDTO(invoice, grace.get(idOf(invoice.hostelId)) ?? 0, todayISO());
}

/** Caution money held: collected minus reversals, deductions, refunds and forfeits. */
async function cautionHeld(match: Record<string, unknown>): Promise<number> {
  const [row] = await CautionEntry.aggregate<{ held: number }>([
    { $match: match },
    { $group: { _id: null, held: { $sum: { $cond: [{ $eq: ['$kind', 'collected'] }, '$amount', { $multiply: ['$amount', -1] }] } } } },
  ]);
  return row?.held ?? 0;
}

/** Mongo match for finance records the member may see, optionally one hostel. */
export function financeScope(m: MembershipContext, hostelId?: string): Record<string, unknown> {
  const organizationId = toObjectId(m.organizationId);
  if (hostelId) {
    if (!canAccessHostel(m, hostelId)) throw notFound('Hostel');
    return { organizationId, hostelId: toObjectId(hostelId) };
  }
  return m.hostelAccess === 'all'
    ? { organizationId }
    : { organizationId, hostelId: { $in: m.hostelIds.map((id) => toObjectId(id)) } };
}

/* --------------------------------- reports --------------------------------- */

/** Everything about one student's fees: invoices, receipts, dues, advance and caution money. */
export async function getStudentAccount(organizationId: string, studentId: string): Promise<StudentAccountDTO> {
  const studentObjectId = toObjectId(studentId);
  const [invoices, payments, caution, gateway] = await Promise.all([
    Invoice.find({ organizationId, studentId: studentObjectId }).sort({ dueDate: -1, createdAt: -1 }).lean(),
    Payment.find({ organizationId, studentId: studentObjectId }).sort({ paidAt: -1 }).lean(),
    cautionHeld({ organizationId: toObjectId(organizationId), studentId: studentObjectId }),
    // Online works when the student's hostel has its own Cashfree keys or the business has keys.
    Student.findOne({ _id: studentObjectId, organizationId })
      .select('hostelId')
      .lean()
      .then((s) => GatewayConfig.exists({ organizationId, hostelId: { $in: s?.hostelId ? [s.hostelId, null] : [null] } })),
  ]);
  const grace = await graceByHostel([...new Set(invoices.map((i) => idOf(i.hostelId)))].map((id) => toObjectId(id)));
  const today = todayISO();
  const dtos = invoices.map((i) => toInvoiceDTO(i, grace.get(idOf(i.hostelId)) ?? 0, today));

  return {
    studentId,
    outstanding: dtos.filter((i) => i.status === 'open').reduce((sum, i) => sum + i.balance, 0),
    overdue: dtos.filter((i) => i.overdue).reduce((sum, i) => sum + i.balance, 0),
    credit: payments.filter((p) => p.status === 'success').reduce((sum, p) => sum + p.unallocated, 0),
    cautionHeld: caution,
    invoices: dtos,
    payments: await toReceiptDTOs(payments),
    onlinePayments: Boolean(gateway),
  };
}

/** Open invoices with their hostel's grace, for dues and overdue numbers. */
async function openInvoices(scope: Record<string, unknown>) {
  const open = await Invoice.find({ ...scope, status: 'open', balance: { $gt: 0 } })
    .select('hostelId studentId dueDate balance status')
    .lean();
  const grace = await graceByHostel([...new Set(open.map((i) => idOf(i.hostelId)))].map((id) => toObjectId(id)));
  return open.map((i) => ({ ...i, grace: grace.get(idOf(i.hostelId)) ?? 0 }));
}

/** This month's billing and collection numbers for the dashboard and the collections screen. */
export async function getCollectionsSummary(
  m: MembershipContext,
  query: { hostelId?: string | undefined; month?: string | undefined },
): Promise<CollectionsSummaryDTO> {
  const scope = financeScope(m, query.hostelId);
  const today = todayISO();
  const month = query.month ?? today.slice(0, 7);
  const monthStart = `${month}-01`;
  const monthEnd = endOfMonth(monthStart);

  const [billedRows, collectedRows, open, caution] = await Promise.all([
    Invoice.aggregate<{ total: number }>([
      {
        $match: {
          ...scope,
          kind: { $in: ['rent', 'charge'] },
          status: { $ne: 'void' },
          issueDate: { $gte: monthStart, $lte: monthEnd },
        },
      },
      { $group: { _id: null, total: { $sum: '$total' } } },
    ]),
    Payment.aggregate<{ _id: PaymentMode; total: number }>([
      {
        $match: {
          ...scope,
          status: 'success',
          paidAt: { $gte: istDayStart(monthStart), $lt: istDayStart(addDaysISO(monthEnd, 1)) },
        },
      },
      { $group: { _id: '$mode', total: { $sum: '$amount' } } },
    ]),
    openInvoices(scope),
    cautionHeld(scope),
  ]);

  const overdue = open.filter((i) => isOverdue(i, i.grace, today));
  // Everything due by the end of this month, older months included; bills for later months left out.
  const dueThisMonth = open.filter((i) => i.dueDate <= monthEnd);
  return {
    month,
    billed: billedRows[0]?.total ?? 0,
    collected: collectedRows.reduce((sum, r) => sum + r.total, 0),
    collectedByMode: Object.fromEntries(collectedRows.map((r) => [r._id, r.total])),
    pending: open.reduce((sum, i) => sum + i.balance, 0),
    pendingTillThisMonth: dueThisMonth.reduce((sum, i) => sum + i.balance, 0),
    pendingTillThisMonthStudents: new Set(dueThisMonth.map((i) => idOf(i.studentId))).size,
    overdueAmount: overdue.reduce((sum, i) => sum + i.balance, 0),
    overdueStudents: new Set(overdue.map((i) => idOf(i.studentId))).size,
    cautionHeld: caution,
  };
}

/** Students who owe money, most overdue first. */
export async function getDues(
  m: MembershipContext,
  query: { hostelId?: string | undefined; q?: string | undefined; overdueOnly: boolean; page: number; limit: number },
): Promise<PaginatedResponse<DuesItemDTO>> {
  const scope = financeScope(m, query.hostelId);
  const today = todayISO();
  const open = await openInvoices(scope);

  const byStudent = new Map<string, { outstanding: number; overdue: number; oldestDueDate: string; daysOverdue: number; openInvoices: number }>();
  for (const invoice of open) {
    const key = idOf(invoice.studentId);
    const entry = byStudent.get(key) ?? { outstanding: 0, overdue: 0, oldestDueDate: invoice.dueDate, daysOverdue: 0, openInvoices: 0 };
    entry.outstanding += invoice.balance;
    entry.openInvoices += 1;
    if (invoice.dueDate < entry.oldestDueDate) entry.oldestDueDate = invoice.dueDate;
    if (isOverdue(invoice, invoice.grace, today)) {
      entry.overdue += invoice.balance;
      entry.daysOverdue = Math.max(entry.daysOverdue, daysBetween(addDaysISO(invoice.dueDate, invoice.grace), today));
    }
    byStudent.set(key, entry);
  }

  const students = await Student.find({ _id: { $in: [...byStudent.keys()] } })
    .select('name phone hostelId currentBedId')
    .lean();
  const [hostels, beds] = await Promise.all([
    Hostel.find({ _id: { $in: students.flatMap((s) => (s.hostelId ? [s.hostelId] : [])) } }).select('name code').lean(),
    Bed.find({ _id: { $in: students.flatMap((s) => (s.currentBedId ? [s.currentBedId] : [])) } }).select('label').lean(),
  ]);
  const hostelById = new Map(hostels.map((h) => [idOf(h._id), { id: idOf(h._id), name: h.name, code: h.code }]));
  const bedLabel = new Map(beds.map((b) => [idOf(b._id), b.label]));

  const q = query.q?.toLowerCase();
  const digits = query.q?.replace(/\D/g, '') ?? '';
  const rows: DuesItemDTO[] = students
    .filter((s) => !q || s.name.toLowerCase().includes(q) || (digits.length >= 3 && s.phone.includes(digits)))
    .map((s) => {
      const entry = byStudent.get(idOf(s._id));
      if (!entry) throw new Error('unreachable');
      return {
        student: {
          id: idOf(s._id),
          name: s.name,
          phone: s.phone,
          bedLabel: s.currentBedId ? (bedLabel.get(idOf(s.currentBedId)) ?? null) : null,
          hostel: s.hostelId ? (hostelById.get(idOf(s.hostelId)) ?? null) : null,
        },
        ...entry,
      };
    })
    .filter((row) => !query.overdueOnly || row.overdue > 0)
    .sort((a, b) => b.daysOverdue - a.daysOverdue || b.outstanding - a.outstanding);

  const start = (query.page - 1) * query.limit;
  return { data: rows.slice(start, start + query.limit), meta: { page: query.page, limit: query.limit, total: rows.length } };
}

/** Receipts in a date range with totals by mode: the daily cash closing report. */
export async function getPayments(
  m: MembershipContext,
  query: {
    hostelId?: string | undefined;
    from?: string | undefined;
    to?: string | undefined;
    mode?: PaymentMode | undefined;
    page: number;
    limit: number;
  },
): Promise<PaginatedResponse<ReceiptDTO> & { totals: { count: number; amount: number; byMode: Partial<Record<PaymentMode, number>> } }> {
  const filter: Record<string, unknown> = { ...financeScope(m, query.hostelId) };
  if (query.mode) filter.mode = query.mode;
  if (query.from || query.to) {
    filter.paidAt = {
      ...(query.from ? { $gte: istDayStart(query.from) } : {}),
      ...(query.to ? { $lt: istDayStart(addDaysISO(query.to, 1)) } : {}),
    };
  }

  const [total, payments, byMode] = await Promise.all([
    Payment.countDocuments(filter),
    Payment.find(filter)
      .sort({ paidAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    Payment.aggregate<{ _id: PaymentMode; total: number; count: number }>([
      { $match: { ...filter, status: 'success' } },
      { $group: { _id: '$mode', total: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
  ]);
  return {
    data: await toReceiptDTOs(payments),
    meta: { page: query.page, limit: query.limit, total },
    totals: {
      count: byMode.reduce((sum, r) => sum + r.count, 0),
      amount: byMode.reduce((sum, r) => sum + r.total, 0),
      byMode: Object.fromEntries(byMode.map((r) => [r._id, r.total])),
    },
  };
}
