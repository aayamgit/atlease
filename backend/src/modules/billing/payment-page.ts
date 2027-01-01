import type { CashConfirmInput, CashRequestDTO, CashRequestInput, GatewayOrderDTO, GatewayOrderResultDTO, InvitePaymentDTO, InvoiceDTO, ReceiptDTO } from '@atlease/shared';
import type { MembershipContext } from '../../lib/auth-context';
import { Hostel } from '../../models/property';
import { Student } from '../../models/residents';
import { checkLatestPayLink, createStudentOrder, createStudentPayLink, payLinksWork, verifyStudentOrder } from '../gateway/gateway.service';
import { claimStateFor, upiFor } from '../upi/upi.service';
import { paySiteUrl } from '../sites/sites.service';
import { confirmCashPayment, listCashCollectors, requestCashPayment } from './cash';
import { getStudentAccount } from './queries';

/*
 * The public payment page a tenant opens from a link (the admission form link after it is
 * submitted, or a rent reminder): what they owe, then online through Cashfree or cash confirmed
 * by the OTP of the person who takes it. Everything is done on behalf of `actor`, who sent the link.
 */

/** Who the page acts for: the link's sender, the tenant, and their hostel. */
export interface PayContext {
  m: MembershipContext;
  actor: string;
  studentId: string;
  hostelId: string;
}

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

export async function getPaymentPage({ m, actor, studentId, hostelId }: PayContext): Promise<InvitePaymentDTO> {
  const [account, student, hostel, collectors, siteUrl, upi, upiClaim, onlinePayments] = await Promise.all([
    getStudentAccount(m.organizationId, studentId),
    Student.findById(studentId).select('name memberCode').lean(),
    Hostel.findById(hostelId).select('name').lean(),
    listCashCollectors(m, actor, hostelId),
    paySiteUrl(m.organizationId),
    upiFor({ m, studentId, hostelId }),
    claimStateFor(studentId),
    payLinksWork(m.organizationId, hostelId),
  ]);
  return {
    studentName: student?.name ?? '',
    hostelName: hostel?.name ?? '',
    outstanding: account.outstanding,
    lines: account.invoices.filter((i) => i.status === 'open' && i.balance > 0).map((i) => ({ label: billLabel(i), amount: i.balance })),
    // The owner's own link for this tenant comes first, so the automatic one stays away.
    onlinePayments: onlinePayments && !upi?.payUrl,
    siteUrl,
    upi,
    upiClaim,
    collectors: collectors.map((c) => ({ id: c.id, name: c.name, role: c.role })),
    receipts: account.payments
      .filter((p) => p.status === 'success')
      .map((p: ReceiptDTO) => ({ id: p.id, receiptNumber: p.receiptNumber, amount: p.amount, mode: p.mode, paidAt: p.paidAt })),
    memberCode: student?.memberCode ?? null,
  };
}

export const createPageOrder = ({ m, actor, studentId }: PayContext): Promise<GatewayOrderDTO> =>
  createStudentOrder(m.organizationId, studentId, actor, undefined);

/** `returnUrl` is this page, where Cashfree sends the tenant back after paying. */
export const createPageLink = ({ m, actor, studentId }: PayContext, returnUrl: string): Promise<{ url: string }> =>
  createStudentPayLink(m.organizationId, studentId, actor, returnUrl);

export const checkPageLink = ({ m, studentId }: PayContext): Promise<GatewayOrderResultDTO | null> => checkLatestPayLink(m.organizationId, studentId);

export const verifyPageOrder = ({ m, studentId }: PayContext, orderId: string): Promise<GatewayOrderResultDTO> =>
  verifyStudentOrder(m.organizationId, studentId, orderId);

export const requestPageCash = ({ m, actor, studentId }: PayContext, input: CashRequestInput, ip?: string): Promise<CashRequestDTO> =>
  requestCashPayment(m, actor, studentId, input, ip);

export const confirmPageCash = ({ m, actor, studentId }: PayContext, input: CashConfirmInput): Promise<ReceiptDTO> =>
  confirmCashPayment(m, actor, studentId, input);
