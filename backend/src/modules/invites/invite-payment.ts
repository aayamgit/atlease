import type { CashConfirmInput, CashRequestDTO, CashRequestInput, GatewayOrderDTO, GatewayOrderResultDTO, InvitePaymentDTO, ReceiptDTO } from '@atlease/shared';
import { loadMembershipContext } from '../../lib/auth-context';
import { AppError } from '../../lib/errors';
import { idOf } from '../../lib/ids';
import { sha256 } from '../../lib/crypto';
import { AdmissionInvite } from '../../models/invites';
import {
  confirmPageCash,
  createPageOrder,
  getPaymentPage,
  requestPageCash,
  verifyPageOrder,
  type PayContext,
} from '../billing/payment-page';

/*
 * After the tenant submits the form, the same link opens a payment page (billing/payment-page).
 * It works for a week after the form, on behalf of the staff member who sent the link.
 */

const PAY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export async function submittedInvite(token: string): Promise<PayContext> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw new AppError(404, 'NOT_FOUND', 'Admission link not found');
  const invite = await AdmissionInvite.findOne({ tokenHash: sha256(token) }).lean();
  if (!invite) throw new AppError(404, 'NOT_FOUND', 'Admission link not found');
  if (invite.status !== 'submitted' || !invite.studentId) {
    throw new AppError(409, 'FORM_NOT_SUBMITTED', 'Please fill in and submit the form first.');
  }
  if (invite.formOnly) {
    throw new AppError(409, 'NO_PAYMENT_STEP', 'This link is only for the form. Your hostel will send you a payment link.');
  }
  if (!invite.submittedAt || Date.now() - invite.submittedAt.getTime() > PAY_WINDOW_MS) {
    throw new AppError(410, 'PAYMENT_LINK_EXPIRED', 'This payment link has expired. Please pay at the hostel or in the atLease app.');
  }
  const m = await loadMembershipContext(idOf(invite.membershipId), idOf(invite.createdBy));
  if (!m) throw new AppError(410, 'PAYMENT_LINK_EXPIRED', 'This link is no longer valid. Please pay at the hostel.');
  return { m, actor: idOf(invite.createdBy), studentId: idOf(invite.studentId), hostelId: idOf(invite.hostelId) };
}

export const getInvitePayment = async (token: string): Promise<InvitePaymentDTO> => getPaymentPage(await submittedInvite(token));

export const createInviteOrder = async (token: string): Promise<GatewayOrderDTO> => createPageOrder(await submittedInvite(token));

export const verifyInviteOrder = async (token: string, orderId: string): Promise<GatewayOrderResultDTO> =>
  verifyPageOrder(await submittedInvite(token), orderId);

export const requestInviteCash = async (token: string, input: CashRequestInput, ip?: string): Promise<CashRequestDTO> =>
  requestPageCash(await submittedInvite(token), input, ip);

export const confirmInviteCash = async (token: string, input: CashConfirmInput): Promise<ReceiptDTO> =>
  confirmPageCash(await submittedInvite(token), input);
