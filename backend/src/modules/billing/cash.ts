import { maskPhone, STAFF_ROLES, type CashCollectorDTO, type CashConfirmInput, type CashRequestDTO, type CashRequestInput, type ReceiptDTO } from '@atlease/shared';
import { env } from '../../config/env';
import { canAccessHostel, type MembershipContext } from '../../lib/auth-context';
import { AppError, badRequest, notFound } from '../../lib/errors';
import { idOf } from '../../lib/ids';
import { CashConfirmation } from '../../models/finance';
import { Membership, User } from '../../models/identity';
import { Student } from '../../models/residents';
import { requestOtp, verifyOtp } from '../auth/otp.service';
import { collectPayment } from './payments';

/*
 * Cash a tenant pays goes to someone: the owner, a warden, a manager... When that is not the
 * person entering it in the app, it is only recorded after that person gives the OTP sent to
 * their phone, so nobody can say "I gave the cash to the owner" without the owner agreeing.
 */

const COLLECTOR_ROLES = ['owner', ...STAFF_ROLES] as const;

async function studentHostel(m: MembershipContext, studentId: string) {
  const student = await Student.findOne({ _id: studentId, organizationId: m.organizationId }).select('hostelId').lean();
  if (!student?.hostelId || !canAccessHostel(m, idOf(student.hostelId))) throw notFound('Student');
  return { hostelId: idOf(student.hostelId) };
}

/** Owner and staff of a hostel who can take cash, the person using the app first. */
export async function listCashCollectors(m: MembershipContext, actorUserId: string, hostelId: string): Promise<CashCollectorDTO[]> {
  if (!canAccessHostel(m, hostelId)) throw notFound('Hostel');
  const memberships = await Membership.find({ organizationId: m.organizationId, role: { $in: COLLECTOR_ROLES }, status: 'active' })
    .select('userId role hostelAccess hostelIds')
    .sort({ createdAt: 1 })
    .lean();
  const here = memberships.filter((x) => x.role === 'owner' || x.hostelAccess === 'all' || x.hostelIds.some((h) => idOf(h) === hostelId));
  const users = await User.find({ _id: { $in: here.map((x) => x.userId) } }).select('name phone').lean();
  const userById = new Map(users.map((u) => [idOf(u._id), u]));
  const list = here.map((x) => {
    const user = userById.get(idOf(x.userId));
    return { id: idOf(x._id), name: user?.name ?? user?.phone ?? 'Staff', role: x.role, isYou: idOf(x.userId) === actorUserId };
  });
  return [...list.filter((c) => c.isYou), ...list.filter((c) => !c.isYou)];
}

async function collectorFor(m: MembershipContext, hostelId: string, membershipId: string) {
  const c = await Membership.findOne({ _id: membershipId, organizationId: m.organizationId, role: { $in: COLLECTOR_ROLES }, status: 'active' })
    .select('userId role hostelAccess hostelIds')
    .lean();
  const works = c && (c.role === 'owner' || c.hostelAccess === 'all' || c.hostelIds.some((h) => idOf(h) === hostelId));
  if (!c || !works) throw badRequest('Choose who has the cash', 'COLLECTOR_NOT_FOUND');
  const user = await User.findById(c.userId).select('name phone').lean();
  if (!user) throw badRequest('Choose who has the cash', 'COLLECTOR_NOT_FOUND');
  return { membershipId: idOf(c._id), userId: idOf(c.userId), name: user.name ?? user.phone, phone: user.phone };
}

/** Starts a cash payment: sends the OTP to the person with the cash, unless that is the actor. */
export async function requestCashPayment(
  m: MembershipContext,
  actorUserId: string,
  studentId: string,
  input: CashRequestInput,
  ip?: string,
): Promise<CashRequestDTO> {
  const { hostelId } = await studentHostel(m, studentId);
  const collector = await collectorFor(m, hostelId, input.collectorId);
  if (collector.userId === actorUserId) {
    return { confirmationId: null, otpRequired: false, collectorName: collector.name, phoneMasked: null, expiresIn: 0 };
  }
  const otp = await requestOtp(collector.phone, ip);
  const confirmation = await CashConfirmation.create({
    organizationId: m.organizationId,
    studentId,
    amount: input.amount,
    collectorMembershipId: collector.membershipId,
    collectorUserId: collector.userId,
    requestedBy: actorUserId,
    expiresAt: new Date(Date.now() + env.OTP_TTL_SECONDS * 1000),
  });
  return {
    confirmationId: idOf(confirmation._id),
    otpRequired: true,
    collectorName: collector.name,
    phoneMasked: maskPhone(collector.phone),
    expiresIn: otp.expiresIn,
  };
}

/** Records the cash once confirmed: by the OTP, or directly when the actor has the cash. */
export async function confirmCashPayment(
  m: MembershipContext,
  actorUserId: string,
  studentId: string,
  input: CashConfirmInput,
): Promise<ReceiptDTO> {
  const { hostelId } = await studentHostel(m, studentId);
  const collector = await collectorFor(m, hostelId, input.collectorId);
  const byOther = collector.userId !== actorUserId;

  if (byOther) {
    if (!input.confirmationId || !input.otp) throw badRequest(`Enter the OTP sent to ${collector.name}`, 'OTP_REQUIRED');
    const pending = await CashConfirmation.findOne({
      _id: input.confirmationId,
      organizationId: m.organizationId,
      studentId,
      requestedBy: actorUserId,
      usedAt: null,
    }).lean();
    if (!pending || pending.expiresAt < new Date()) {
      throw new AppError(400, 'OTP_EXPIRED', 'This OTP has expired. Please send a new one.');
    }
    if (pending.amount !== input.amount || idOf(pending.collectorMembershipId) !== collector.membershipId) {
      throw badRequest('The amount or the person changed. Please send a new OTP.', 'CASH_CHANGED');
    }
    await verifyOtp(collector.phone, input.otp);
    // One payment per confirmation, even if the button is pressed twice.
    const claimed = await CashConfirmation.updateOne({ _id: pending._id, usedAt: null }, { $set: { usedAt: new Date() } });
    if (claimed.modifiedCount !== 1) throw new AppError(400, 'OTP_EXPIRED', 'This payment was already recorded.');
  }

  const receipt = await collectPayment(
    m,
    actorUserId,
    studentId,
    {
      amount: input.amount,
      mode: 'cash',
      remarks: byOther ? `Cash with ${collector.name}, confirmed by OTP` : undefined,
    },
    { collectedBy: collector.userId },
  );
  if (byOther && input.confirmationId) {
    await CashConfirmation.updateOne({ _id: input.confirmationId }, { $set: { paymentId: receipt.id } });
  }
  return receipt;
}
