/** The core money movements: invoice totals, allocating payments, using advance credit. */
import type { ClientSession, Types } from 'mongoose';
import { CautionEntry, Invoice, Payment, type InvoiceDoc, type PaymentDoc } from '../../models/finance';

/** total = items - discount; balance = total - paid - waived; open until the balance is zero. */
export function recalcInvoice(invoice: InvoiceDoc): void {
  const itemsTotal = invoice.items.reduce((sum, item) => sum + item.amount, 0);
  invoice.total = Math.max(0, itemsTotal - invoice.discount);
  invoice.balance = Math.max(0, invoice.total - invoice.paid - invoice.waived);
  if (invoice.status !== 'void') invoice.status = invoice.balance === 0 ? 'paid' : 'open';
}

/**
 * Spends a payment's unallocated money on the student's open invoices: the `preferred`
 * invoices first (in that order), then oldest due date first. Whatever is left stays on the
 * payment as advance credit. Money paid towards a caution invoice is recorded in the caution
 * ledger. The caller saves the payment.
 */
export async function allocate(payment: PaymentDoc, preferred: readonly string[], session: ClientSession): Promise<void> {
  if (payment.unallocated <= 0) return;
  const open = await Invoice.find({
    organizationId: payment.organizationId,
    studentId: payment.studentId,
    status: 'open',
  })
    .sort({ dueDate: 1, createdAt: 1 })
    .session(session);
  const rank = new Map(preferred.map((id, index) => [id, index]));
  const last = Number.MAX_SAFE_INTEGER;
  open.sort((a, b) => (rank.get(a.id) ?? last) - (rank.get(b.id) ?? last));

  const now = new Date();
  for (const invoice of open) {
    if (payment.unallocated <= 0) break;
    const amount = Math.min(payment.unallocated, invoice.balance);
    if (amount <= 0) continue;
    invoice.paid += amount;
    recalcInvoice(invoice);
    await invoice.save({ session });
    payment.allocations.push({ invoiceId: invoice._id, amount, at: now });
    payment.unallocated -= amount;
    if (invoice.kind === 'caution') {
      await new CautionEntry({
        organizationId: invoice.organizationId,
        hostelId: invoice.hostelId,
        studentId: invoice.studentId,
        stayId: invoice.stayId,
        kind: 'collected',
        amount,
        paymentId: payment._id,
        invoiceId: invoice._id,
      }).save({ session });
    }
  }
}

/** Uses any advance the student has paid against their open invoices, oldest payment first. */
export async function applyCredit(
  studentId: Types.ObjectId,
  organizationId: Types.ObjectId,
  session: ClientSession,
): Promise<void> {
  const withCredit = await Payment.find({ organizationId, studentId, status: 'success', unallocated: { $gt: 0 } })
    .sort({ paidAt: 1 })
    .session(session);
  for (const payment of withCredit) {
    await allocate(payment, [], session);
    await payment.save({ session });
  }
}
