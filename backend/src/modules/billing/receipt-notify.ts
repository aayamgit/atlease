/**
 * After a payment: the tenant and their parents get "payment received" with the receipt PDF link on
 * WhatsApp; the tenant also by SMS (when its DLT template is set up) and app notification. Runs in the background; a
 * failure is logged.
 */
import { env } from '../../config/env';
import { idOf } from '../../lib/ids';
import { logger } from '../../lib/logger';
import { Membership } from '../../models/identity';
import { Invoice, Payment } from '../../models/finance';
import { Hostel } from '../../models/property';
import { Student } from '../../models/residents';
import { getSmsProvider } from '../auth/sms';
import { notify } from '../notifications/notify';
import { sendWhatsAppTemplate, whatsappReady } from '../notifications/whatsapp';
import { monthsLabel } from '../reminders/reminders.service';
import { receiptPdfUrl } from './queries';

const rupees = (paise: number) => (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/** Father and mother (or a guardian in their place), each number once and never the tenant's own. */
function parentsOf(student: { phone: string; guardians?: { name: string; relation: string; phone: string }[] | null }) {
  const all = student.guardians ?? [];
  const parents = all.filter((g) => g.relation === 'father' || g.relation === 'mother');
  const seen = new Set([student.phone]);
  return (parents.length ? parents : all.filter((g) => g.relation === 'guardian')).filter((g) => {
    if (!g.phone || seen.has(g.phone)) return false;
    seen.add(g.phone);
    return true;
  });
}

/** Sends the payment received message for one payment. Resolves when done; never throws. */
type Sent = 'sent' | 'failed' | 'skipped';

export async function notifyPaymentReceived(paymentId: string): Promise<{ whatsapp: Sent; parents: number; sms: Sent; push: number }> {
  try {
    const payment = await Payment.findById(paymentId).lean();
    if (!payment || payment.status !== 'success' || !payment.receiptToken) return { whatsapp: 'skipped', parents: 0, sms: 'skipped', push: 0 };
    const [student, hostel, bills, login] = await Promise.all([
      Student.findById(payment.studentId).select('name phone guardians').lean(),
      Hostel.findById(payment.hostelId).select('name').lean(),
      Invoice.find({ _id: { $in: payment.allocations.map((a) => a.invoiceId) }, kind: { $in: ['rent', 'charge'] } })
        .select('periodFrom issueDate')
        .lean(),
      Membership.findOne({ studentId: payment.studentId, role: 'student', status: 'active' }).select('userId').lean(),
    ]);
    if (!student) return { whatsapp: 'skipped', parents: 0, sms: 'skipped', push: 0 };

    const link = receiptPdfUrl(payment.receiptToken);
    const months = bills.map((b) => (b.periodFrom ?? b.issueDate).slice(0, 7));
    // Only a deposit, or money paid ahead: say so instead of a month.
    const month = months.length ? monthsLabel(months) : payment.unallocated > 0 ? 'advance' : 'deposit';
    const name = firstName(student.name);
    const hostelName = hostel?.name ?? 'your hostel';

    let whatsapp: Sent = 'skipped';
    /** How many parents WhatsApp accepted the message for. */
    let parents = 0;
    if (whatsappReady()) {
      try {
        await sendWhatsAppTemplate(student.phone, {
          name: env.WHATSAPP_RECEIPT_TEMPLATE,
          body: [name, hostelName, rupees(payment.amount), month, payment.receiptNumber],
          button: payment.receiptToken,
        });
        whatsapp = 'sent';
      } catch (err) {
        logger.warn({ err, paymentId }, 'Receipt WhatsApp failed');
        whatsapp = 'failed';
      }
      for (const parent of parentsOf(student)) {
        try {
          await sendWhatsAppTemplate(parent.phone, {
            name: env.WHATSAPP_RECEIPT_TEMPLATE,
            // Says whose fees these are: a parent may have two children in the hostel.
            body: [`${firstName(parent.name)} (${parent.relation === 'guardian' ? 'guardian' : 'parent'} of ${name})`, hostelName, rupees(payment.amount), month, payment.receiptNumber],
            button: payment.receiptToken,
          });
          parents += 1;
        } catch (err) {
          logger.warn({ err, paymentId }, 'Receipt WhatsApp to a parent failed');
        }
      }
    }

    let sms: Sent = 'skipped';
    const provider = getSmsProvider();
    if (provider.canSendReceipts) {
      try {
        await provider.sendReceipt(student.phone, { name, amount: rupees(payment.amount), month, hostel: hostelName, receipt: payment.receiptNumber, link });
        sms = 'sent';
      } catch (err) {
        logger.warn({ err, paymentId }, 'Receipt SMS failed');
        sms = 'failed';
      }
    }
    let push = 0;
    if (login) {
      const result = await notify([login.userId], {
        title: 'Payment received',
        body: `Rs ${rupees(payment.amount)} received for ${month} at ${hostelName}. Tap for your receipt.`,
        kind: 'payment_received',
        data: { url: link, paymentId: idOf(payment._id) },
        organizationId: payment.organizationId,
      });
      push = result.sent;
    }
    // The owner hears of every payment they did not take themselves (online, link, staff).
    const owners = await Membership.find({ organizationId: payment.organizationId, role: 'owner', status: 'active' }).select('userId').lean();
    const others = owners.map((o) => idOf(o.userId)).filter((id) => !payment.collectedBy || id !== idOf(payment.collectedBy));
    if (others.length) {
      await notify(others, {
        title: `Rs ${rupees(payment.amount)} received`,
        body: `${student.name} paid for ${month} (${payment.mode === 'cashfree' ? 'online' : payment.mode}). Receipt ${payment.receiptNumber}.`,
        kind: 'payment_received',
        data: { paymentId: idOf(payment._id), studentId: idOf(payment.studentId) },
        organizationId: payment.organizationId,
      });
    }
    return { whatsapp, parents, sms, push };
  } catch (err) {
    logger.error({ err, paymentId }, 'Payment received message failed');
    return { whatsapp: 'failed', parents: 0, sms: 'failed', push: 0 };
  }
}

/** Fire and forget after a payment is saved. Tests call notifyPaymentReceived directly. */
export function afterPayment(paymentId: string): void {
  if (env.NODE_ENV === 'test') return;
  void notifyPaymentReceived(paymentId);
}
