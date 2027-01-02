import {
  formatINR,
  todayISO,
  type CollectPaymentInput,
  type CreateChargeInput,
  type ReceiptDTO,
  type InvoiceDTO,
} from '@atlease/shared';
import { canAccessHostel, type MembershipContext } from '../../lib/auth-context';
import { withTransaction } from '../../lib/db';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { idOf } from '../../lib/ids';
import { CautionEntry, Invoice, Payment } from '../../models/finance';
import { Stay, Student } from '../../models/residents';
import { createInvoice } from './invoices';
import { allocate, applyCredit, recalcInvoice } from './ledger';
import { assignMemberCode } from '../members/member-codes';
import { nextDocumentNumber } from './numbering';
import { getInvoiceDTO, getReceiptDTO } from './queries';
import { afterPayment } from './receipt-notify';

/** A student the member may handle money for (their hostel is accessible). */
async function accessibleStudent(m: MembershipContext, studentId: string) {
  const student = await Student.findOne({ _id: studentId, organizationId: m.organizationId })
    .select('organizationId name hostelId currentStayId')
    .lean();
  if (!student || !student.hostelId || !canAccessHostel(m, idOf(student.hostelId))) throw notFound('Student');
  return student;
}

/** Records money taken by staff (cash, UPI, cheque...) and issues a receipt. */
export async function collectPayment(
  m: MembershipContext,
  actorUserId: string,
  studentId: string,
  input: CollectPaymentInput,
  /** Who has the money, when it is not the person recording it (confirmed by their OTP). */
  options: { collectedBy?: string; allowCash?: boolean } = {},
): Promise<ReceiptDTO> {
  // Cash is only recorded through the OTP flow (cash.ts), where the person who has it confirms.
  if (input.mode === 'cash' && !options.allowCash) {
    throw badRequest('Cash needs the OTP of the person who has the money. Use Take payment and choose Cash.', 'CASH_NEEDS_OTP');
  }
  const student = await accessibleStudent(m, studentId);
  const today = todayISO();
  const paidOn = input.paidOn ?? today;
  if (paidOn > today) throw badRequest('The payment date cannot be in the future', 'INVALID_DATE');
  const paidAt = paidOn === today ? new Date() : new Date(`${paidOn}T12:00:00+05:30`);

  const paymentId = await withTransaction(async (session) => {
    const payment = new Payment({
      organizationId: m.organizationId,
      hostelId: student.hostelId,
      studentId: student._id,
      stayId: student.currentStayId ?? undefined,
      receiptNumber: await nextDocumentNumber(m.organizationId, 'RCPT', paidOn, session),
      amount: input.amount,
      mode: input.mode,
      reference: input.reference,
      paidTo: input.paidTo || undefined,
      paidAt,
      collectedBy: options.collectedBy ?? actorUserId,
      remarks: input.remarks,
      unallocated: input.amount,
    });
    await allocate(payment, input.invoiceIds ?? [], session);
    await payment.save({ session });
    await assignMemberCode(student._id, student.hostelId, session);
    return idOf(payment._id);
  });
  // "Payment received" with the receipt link, in the background.
  afterPayment(paymentId);
  return getReceiptDTO(m.organizationId, paymentId);
}

async function findPaymentForAction(m: MembershipContext, paymentId: string) {
  const payment = await Payment.findOne({ _id: paymentId, organizationId: m.organizationId }).lean();
  if (!payment || !canAccessHostel(m, idOf(payment.hostelId))) throw notFound('Receipt');
  return payment;
}

/**
 * Cancels a receipt: every invoice it paid owes that money again and caution money it paid is
 * reversed. Owner only. Online payments are not cancelled here: the money really arrived, so it
 * goes back through a Cashfree refund instead.
 */
export async function voidPayment(m: MembershipContext, actorUserId: string, paymentId: string, reason: string): Promise<ReceiptDTO> {
  const existing = await findPaymentForAction(m, paymentId);
  if (existing.status === 'void') throw conflict('This receipt is already cancelled', 'ALREADY_VOID');
  if (existing.mode === 'cashfree') {
    throw conflict('Online payments are returned with a Cashfree refund, not cancelled here', 'ONLINE_PAYMENT');
  }

  await withTransaction(async (session) => {
    const payment = await Payment.findById(paymentId).session(session);
    if (!payment || payment.status === 'void') throw conflict('This receipt is already cancelled', 'ALREADY_VOID');
    for (const allocation of payment.allocations) {
      const invoice = await Invoice.findById(allocation.invoiceId).session(session);
      if (!invoice) continue;
      invoice.paid = Math.max(0, invoice.paid - allocation.amount);
      recalcInvoice(invoice);
      await invoice.save({ session });
      if (invoice.kind === 'caution') {
        await new CautionEntry({
          organizationId: invoice.organizationId,
          hostelId: invoice.hostelId,
          studentId: invoice.studentId,
          stayId: invoice.stayId,
          kind: 'reversal',
          amount: allocation.amount,
          paymentId: payment._id,
          invoiceId: invoice._id,
          reason,
          createdBy: actorUserId,
        }).save({ session });
      }
    }
    payment.status = 'void';
    payment.unallocated = 0;
    payment.set('voidInfo', { reason, by: actorUserId, at: new Date() });
    await payment.save({ session });
  });
  return getReceiptDTO(m.organizationId, paymentId);
}

async function findInvoiceForAction(m: MembershipContext, invoiceId: string) {
  const invoice = await Invoice.findOne({ _id: invoiceId, organizationId: m.organizationId }).select('hostelId').lean();
  if (!invoice || !canAccessHostel(m, idOf(invoice.hostelId))) throw notFound('Invoice');
}

/** Lowers what is owed on an open invoice. Owner approved. */
export async function discountInvoice(
  m: MembershipContext,
  actorUserId: string,
  invoiceId: string,
  amount: number,
  reason: string,
): Promise<InvoiceDTO> {
  await findInvoiceForAction(m, invoiceId);
  await withTransaction(async (session) => {
    const invoice = await Invoice.findById(invoiceId).session(session);
    if (!invoice || invoice.status !== 'open') throw conflict('Only unpaid invoices can be discounted', 'INVOICE_NOT_OPEN');
    if (amount > invoice.balance) {
      throw badRequest(`The discount cannot be more than the balance (${formatINR(invoice.balance)})`, 'DISCOUNT_TOO_LARGE');
    }
    invoice.discount += amount;
    invoice.adjustments.push({ kind: 'discount', amount, reason, by: actorUserId, at: new Date() });
    recalcInvoice(invoice);
    await invoice.save({ session });
  });
  return getInvoiceDTO(m.organizationId, invoiceId);
}

/** Writes off the remaining balance. Owner approved; the amount stays visible as waived. */
export async function waiveInvoice(m: MembershipContext, actorUserId: string, invoiceId: string, reason: string): Promise<InvoiceDTO> {
  await findInvoiceForAction(m, invoiceId);
  await withTransaction(async (session) => {
    const invoice = await Invoice.findById(invoiceId).session(session);
    if (!invoice || invoice.status !== 'open') throw conflict('Only unpaid invoices can be waived', 'INVOICE_NOT_OPEN');
    const amount = invoice.balance;
    invoice.waived += amount;
    invoice.adjustments.push({ kind: 'waiver', amount, reason, by: actorUserId, at: new Date() });
    recalcInvoice(invoice);
    await invoice.save({ session });
  });
  return getInvoiceDTO(m.organizationId, invoiceId);
}

/** Cancels an invoice raised by mistake. Not allowed once money was paid against it. */
export async function voidInvoice(m: MembershipContext, actorUserId: string, invoiceId: string, reason: string): Promise<InvoiceDTO> {
  await findInvoiceForAction(m, invoiceId);
  await withTransaction(async (session) => {
    const invoice = await Invoice.findById(invoiceId).session(session);
    if (!invoice || invoice.status === 'void') throw conflict('This invoice is already cancelled', 'ALREADY_VOID');
    if (invoice.paid > 0) {
      throw conflict('Money was paid against this invoice. Cancel those receipts first, or waive the balance.', 'INVOICE_HAS_PAYMENTS');
    }
    invoice.adjustments.push({ kind: 'void', amount: invoice.balance, reason, by: actorUserId, at: new Date() });
    invoice.status = 'void';
    invoice.balance = 0;
    await invoice.save({ session });
  });
  return getInvoiceDTO(m.organizationId, invoiceId);
}

/** Bills one-off charges such as electricity, laundry or damages. Advance credit is used first. */
export async function createCharge(
  m: MembershipContext,
  actorUserId: string,
  studentId: string,
  input: CreateChargeInput,
): Promise<InvoiceDTO> {
  const student = await accessibleStudent(m, studentId);
  const stay = student.currentStayId
    ? await Stay.findById(student.currentStayId).select('hostelId').lean()
    : await Stay.findOne({ studentId: student._id }).sort({ createdAt: -1 }).select('hostelId').lean();
  if (!stay) throw badRequest('This student has never stayed here, so there is nothing to bill', 'NO_STAY');

  const invoiceId = await withTransaction(async (session) => {
    const invoice = await createInvoice(
      {
        organizationId: student.organizationId,
        hostelId: stay.hostelId,
        studentId: student._id,
        stayId: stay._id,
        kind: 'charge',
        items: input.items,
        issueDate: todayISO(),
        dueDate: input.dueDate,
        createdBy: actorUserId,
      },
      session,
    );
    await applyCredit(student._id, student.organizationId, session);
    return idOf(invoice._id);
  });
  return getInvoiceDTO(m.organizationId, invoiceId);
}
