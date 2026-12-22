import type { CashConfirmInput, CashRequestDTO, CashRequestInput, GatewayOrderDTO, GatewayOrderResultDTO, InvitePaymentDTO, InvoiceDTO, ReceiptDTO } from '@atlease/shared';
import { loadMembershipContext } from '../../lib/auth-context';
import { AppError } from '../../lib/errors';
import { idOf } from '../../lib/ids';
import { sha256 } from '../../lib/crypto';
import { AdmissionInvite } from '../../models/invites';
import { Hostel } from '../../models/property';
import { Student } from '../../models/residents';
import { confirmCashPayment, listCashCollectors, requestCashPayment } from '../billing/cash';
import { getStudentAccount } from '../billing/queries';
import { createStudentOrder, verifyStudentOrder } from '../gateway/gateway.service';

/*
 * After the tenant submits the form, the same link opens a payment page: online through Cashfree,
 * or cash confirmed by the OTP of the person who takes it. It works for a week after the form.
 * Everything is done on behalf of the staff member who sent the link.
 */

const PAY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[(m ?? 1) - 1]} ${y}`;
};

function billLabel(i: InvoiceDTO): string {
  if (i.kind === 'caution') return 'Caution money';
  if (i.kind === 'rent' && i.periodFrom && i.periodTo) return `Rent · ${day(i.periodFrom)} - ${day(i.periodTo)}`;
  return i.items[0]?.description ?? 'Charges';
}

async function submittedInvite(token: string) {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw new AppError(404, 'NOT_FOUND', 'Admission link not found');
  const invite = await AdmissionInvite.findOne({ tokenHash: sha256(token) }).lean();
  if (!invite) throw new AppError(404, 'NOT_FOUND', 'Admission link not found');
  if (invite.status !== 'submitted' || !invite.studentId) {
    throw new AppError(409, 'FORM_NOT_SUBMITTED', 'Please fill in and submit the form first.');
  }
  if (!invite.submittedAt || Date.now() - invite.submittedAt.getTime() > PAY_WINDOW_MS) {
    throw new AppError(410, 'PAYMENT_LINK_EXPIRED', 'This payment link has expired. Please pay at the hostel or in the atLease app.');
  }
  const m = await loadMembershipContext(idOf(invite.membershipId), idOf(invite.createdBy));
  if (!m) throw new AppError(410, 'PAYMENT_LINK_EXPIRED', 'This link is no longer valid. Please pay at the hostel.');
  return { m, actor: idOf(invite.createdBy), studentId: idOf(invite.studentId), hostelId: idOf(invite.hostelId) };
}

export async function getInvitePayment(token: string): Promise<InvitePaymentDTO> {
  const { m, actor, studentId, hostelId } = await submittedInvite(token);
  const [account, student, hostel, collectors] = await Promise.all([
    getStudentAccount(m.organizationId, studentId),
    Student.findById(studentId).select('name memberCode').lean(),
    Hostel.findById(hostelId).select('name').lean(),
    listCashCollectors(m, actor, hostelId),
  ]);
  return {
    studentName: student?.name ?? '',
    hostelName: hostel?.name ?? '',
    outstanding: account.outstanding,
    lines: account.invoices.filter((i) => i.status === 'open' && i.balance > 0).map((i) => ({ label: billLabel(i), amount: i.balance })),
    onlinePayments: account.onlinePayments,
    collectors: collectors.map((c) => ({ id: c.id, name: c.name, role: c.role })),
    receipts: account.payments
      .filter((p) => p.status === 'success')
      .map((p: ReceiptDTO) => ({ id: p.id, receiptNumber: p.receiptNumber, amount: p.amount, mode: p.mode, paidAt: p.paidAt })),
    memberCode: student?.memberCode ?? null,
  };
}

export async function createInviteOrder(token: string): Promise<GatewayOrderDTO> {
  const { m, actor, studentId } = await submittedInvite(token);
  return createStudentOrder(m.organizationId, studentId, actor, undefined);
}

export async function verifyInviteOrder(token: string, orderId: string): Promise<GatewayOrderResultDTO> {
  const { m, studentId } = await submittedInvite(token);
  return verifyStudentOrder(m.organizationId, studentId, orderId);
}

export async function requestInviteCash(token: string, input: CashRequestInput, ip?: string): Promise<CashRequestDTO> {
  const { m, actor, studentId } = await submittedInvite(token);
  return requestCashPayment(m, actor, studentId, input, ip);
}

export async function confirmInviteCash(token: string, input: CashConfirmInput): Promise<ReceiptDTO> {
  const { m, actor, studentId } = await submittedInvite(token);
  return confirmCashPayment(m, actor, studentId, input);
}
