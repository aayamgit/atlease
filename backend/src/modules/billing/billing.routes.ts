import {
  collectionsQuerySchema,
  cashConfirmSchema,
  cashRequestSchema,
  collectPaymentSchema,
  createGatewayOrderSchema,
  createChargeSchema,
  discountSchema,
  duesQuerySchema,
  otherPaymentConfirmSchema,
  paymentsQuerySchema,
  reasonOnlySchema,
  sendRemindersSchema,
  todayISO,
} from '@atlease/shared';
import { Router } from 'express';
import { audit } from '../../lib/audit';
import { canAccessHostel, getAuth, getMembership, type MembershipContext } from '../../lib/auth-context';
import { badRequest, notFound } from '../../lib/errors';
import { idOf, idParam } from '../../lib/ids';
import { parse } from '../../lib/validate';
import { requirePermission, requireRole } from '../../middleware/auth';
import { Student } from '../../models/residents';
import { createStudentOrder, verifyStudentOrder } from '../gateway/gateway.service';
import { getDeposits, getMonthlyCollection } from './monthly';
import { sendReminders } from '../reminders/reminders.service';
import { confirmCashPayment, confirmOtherPayment, listCashCollectors, requestCashPayment, requestOtherPayment } from './cash';
import { runBillingJobs } from './invoices';
import { createCharge, discountInvoice, voidInvoice, voidPayment, waiveInvoice } from './payments';
import { getCollectionsSummary, getDues, getInvoiceDTO, getPayments, getReceiptDTO, getStudentAccount } from './queries';

async function assertStudentAccess(m: MembershipContext, studentId: string): Promise<void> {
  const student = await Student.findOne({ _id: studentId, organizationId: m.organizationId }).select('hostelId').lean();
  const visible = student && (student.hostelId ? canAccessHostel(m, idOf(student.hostelId)) : m.hostelAccess === 'all');
  if (!visible) throw notFound('Student');
}

/** Mounted at /v1 behind authenticate + requireMembership. */
export const billingRouter = Router();

/* ------------------------------ per student ------------------------------- */

billingRouter.get('/students/:studentId/account', requirePermission('fee.read'), async (req, res) => {
  const m = getMembership(req);
  const studentId = idParam(req.params.studentId, 'Student');
  await assertStudentAccess(m, studentId);
  res.json({ data: await getStudentAccount(m.organizationId, studentId) });
});

/** Old apps recorded UPI, cheque... here without an OTP. Nothing is recorded this way any more. */
billingRouter.post('/students/:studentId/payments', requirePermission('payment.collect'), (_req, _res) => {
  throw badRequest('This payment now needs an OTP. Please update the atLease app, then use Collect payment.', 'OTP_REQUIRED');
});

/* ------- UPI to another number, cheque...: confirmed by the owner's OTP ------- */

billingRouter.post('/students/:studentId/payments/other-request', requirePermission('payment.collect'), async (req, res) => {
  const input = parse(collectPaymentSchema, req.body);
  const studentId = idParam(req.params.studentId, 'Student');
  res.status(201).json({ data: await requestOtherPayment(getMembership(req), getAuth(req).userId, studentId, input, req.ip) });
});

billingRouter.post('/students/:studentId/payments/other-confirm', requirePermission('payment.collect'), async (req, res) => {
  const input = parse(otherPaymentConfirmSchema, req.body);
  const studentId = idParam(req.params.studentId, 'Student');
  const receipt = await confirmOtherPayment(getMembership(req), getAuth(req).userId, studentId, input);
  await audit(req, {
    action: 'payment.collect',
    entityType: 'Payment',
    entityId: receipt.id,
    meta: { studentId, amount: receipt.amount, mode: receipt.mode, receiptNumber: receipt.receiptNumber, paidTo: receipt.paidTo, otp: true },
  });
  res.status(201).json({ data: receipt });
});

/* ------------------------- cash, confirmed by OTP ------------------------- */

billingRouter.get('/hostels/:hostelId/cash-collectors', requirePermission('payment.collect'), async (req, res) => {
  const hostelId = idParam(req.params.hostelId, 'Hostel');
  res.json({ data: await listCashCollectors(getMembership(req), getAuth(req).userId, hostelId) });
});

billingRouter.post('/students/:studentId/payments/cash-request', requirePermission('payment.collect'), async (req, res) => {
  const input = parse(cashRequestSchema, req.body);
  const studentId = idParam(req.params.studentId, 'Student');
  res.status(201).json({ data: await requestCashPayment(getMembership(req), getAuth(req).userId, studentId, input, req.ip) });
});

billingRouter.post('/students/:studentId/payments/cash-confirm', requirePermission('payment.collect'), async (req, res) => {
  const input = parse(cashConfirmSchema, req.body);
  const studentId = idParam(req.params.studentId, 'Student');
  const receipt = await confirmCashPayment(getMembership(req), getAuth(req).userId, studentId, input);
  await audit(req, {
    action: 'payment.collect',
    entityType: 'Payment',
    entityId: receipt.id,
    meta: { studentId, amount: receipt.amount, mode: 'cash', receiptNumber: receipt.receiptNumber, collectorId: input.collectorId, otp: Boolean(input.otp) },
  });
  res.status(201).json({ data: receipt });
});

/* ------------------- online, on the owner's or staff's phone ------------------- */

billingRouter.post('/students/:studentId/payments/orders', requirePermission('payment.collect'), async (req, res) => {
  const { invoiceIds } = parse(createGatewayOrderSchema, req.body ?? {});
  const m = getMembership(req);
  const studentId = idParam(req.params.studentId, 'Student');
  await assertStudentAccess(m, studentId);
  res.status(201).json({ data: await createStudentOrder(m.organizationId, studentId, getAuth(req).userId, invoiceIds) });
});

billingRouter.post('/students/:studentId/payments/orders/:orderId/verify', requirePermission('payment.collect'), async (req, res) => {
  const m = getMembership(req);
  const studentId = idParam(req.params.studentId, 'Student');
  await assertStudentAccess(m, studentId);
  res.json({ data: await verifyStudentOrder(m.organizationId, studentId, String(req.params.orderId)) });
});

billingRouter.post('/students/:studentId/invoices', requirePermission('fee.manage'), async (req, res) => {
  const input = parse(createChargeSchema, req.body);
  const studentId = idParam(req.params.studentId, 'Student');
  const invoice = await createCharge(getMembership(req), getAuth(req).userId, studentId, input);
  await audit(req, { action: 'invoice.create', entityType: 'Invoice', entityId: invoice.id, meta: { studentId, total: invoice.total } });
  res.status(201).json({ data: invoice });
});

/* ------------------------------- receipts --------------------------------- */

billingRouter.get('/payments/:paymentId', requirePermission('payment.read'), async (req, res) => {
  const m = getMembership(req);
  const receipt = await getReceiptDTO(m.organizationId, idParam(req.params.paymentId, 'Receipt'));
  if (!canAccessHostel(m, receipt.hostelId)) throw notFound('Receipt');
  res.json({ data: receipt });
});

billingRouter.post('/payments/:paymentId/void', requirePermission('payment.void'), async (req, res) => {
  const { reason } = parse(reasonOnlySchema, req.body);
  const paymentId = idParam(req.params.paymentId, 'Receipt');
  const receipt = await voidPayment(getMembership(req), getAuth(req).userId, paymentId, reason);
  await audit(req, { action: 'payment.void', entityType: 'Payment', entityId: paymentId, meta: { reason, amount: receipt.amount } });
  res.json({ data: receipt });
});

/* -------------------------------- invoices -------------------------------- */

billingRouter.get('/invoices/:invoiceId', requirePermission('fee.read'), async (req, res) => {
  const m = getMembership(req);
  const invoice = await getInvoiceDTO(m.organizationId, idParam(req.params.invoiceId, 'Invoice'));
  if (!canAccessHostel(m, invoice.hostelId)) throw notFound('Invoice');
  res.json({ data: invoice });
});

/* ------------------------- invoice adjustments (owner) --------------------- */

billingRouter.post('/invoices/:invoiceId/discount', requirePermission('discount.approve'), async (req, res) => {
  const { amount, reason } = parse(discountSchema, req.body);
  const invoiceId = idParam(req.params.invoiceId, 'Invoice');
  const invoice = await discountInvoice(getMembership(req), getAuth(req).userId, invoiceId, amount, reason);
  await audit(req, { action: 'invoice.discount', entityType: 'Invoice', entityId: invoiceId, meta: { amount, reason } });
  res.json({ data: invoice });
});

billingRouter.post('/invoices/:invoiceId/waive', requirePermission('discount.approve'), async (req, res) => {
  const { reason } = parse(reasonOnlySchema, req.body);
  const invoiceId = idParam(req.params.invoiceId, 'Invoice');
  const invoice = await waiveInvoice(getMembership(req), getAuth(req).userId, invoiceId, reason);
  await audit(req, { action: 'invoice.waive', entityType: 'Invoice', entityId: invoiceId, meta: { reason, amount: invoice.waived } });
  res.json({ data: invoice });
});

billingRouter.post('/invoices/:invoiceId/void', requirePermission('payment.void'), async (req, res) => {
  const { reason } = parse(reasonOnlySchema, req.body);
  const invoiceId = idParam(req.params.invoiceId, 'Invoice');
  const invoice = await voidInvoice(getMembership(req), getAuth(req).userId, invoiceId, reason);
  await audit(req, { action: 'invoice.void', entityType: 'Invoice', entityId: invoiceId, meta: { reason } });
  res.json({ data: invoice });
});

/* ------------------------------ collections -------------------------------- */

billingRouter.get('/collections/summary', requirePermission('fee.read'), async (req, res) => {
  const query = parse(collectionsQuerySchema, req.query);
  res.json({ data: await getCollectionsSummary(getMembership(req), query) });
});

/** Rent and charges for one month: collected, pending (earlier months carried in), paid and due lists. */
billingRouter.get('/collections/monthly', requirePermission('fee.read'), async (req, res) => {
  const query = parse(collectionsQuerySchema, req.query);
  res.json({ data: await getMonthlyCollection(getMembership(req), { ...query, month: query.month ?? todayISO().slice(0, 7) }) });
});

/** Rent reminders with a payment link, to every tenant who owes money (or the ones chosen). */
billingRouter.post('/collections/reminders', requirePermission('payment.collect'), async (req, res) => {
  const input = parse(sendRemindersSchema, req.body);
  const result = await sendReminders(getMembership(req), getAuth(req).userId, input);
  await audit(req, { action: 'reminder.send', entityType: 'Organization', entityId: getMembership(req).organizationId, meta: { ...result, channels: input.channels } });
  res.json({ data: result });
});

/** Caution deposits: held, still to collect, and to refund to tenants who have left. */
billingRouter.get('/collections/deposits', requirePermission('fee.read'), async (req, res) => {
  const query = parse(collectionsQuerySchema, req.query);
  res.json({ data: await getDeposits(getMembership(req), query) });
});

billingRouter.get('/collections/dues', requirePermission('fee.read'), async (req, res) => {
  const query = parse(duesQuerySchema, req.query);
  res.json(await getDues(getMembership(req), query));
});

billingRouter.get('/collections/payments', requirePermission('payment.read'), async (req, res) => {
  const query = parse(paymentsQuerySchema, req.query);
  res.json(await getPayments(getMembership(req), query));
});

/** Runs today's billing for the caller's business now (it also runs every hour on its own). */
billingRouter.post('/billing/run', requirePermission('org.manage'), async (req, res) => {
  res.json({ data: await runBillingJobs(todayISO(), getMembership(req).organizationId) });
});

/* ------------------------------ student's own ------------------------------ */

billingRouter.get('/my/account', requireRole('student'), async (req, res) => {
  const m = getMembership(req);
  if (!m.studentId) throw notFound('Student');
  res.json({ data: await getStudentAccount(m.organizationId, m.studentId) });
});
