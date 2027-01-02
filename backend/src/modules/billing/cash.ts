import {
  formatINR,
  maskPhone,
  STAFF_ROLES,
  todayISO,
  type CashCollectorDTO,
  type CashConfirmInput,
  type CashRequestDTO,
  type CashRequestInput,
  type CollectPaymentInput,
  type OfflinePaymentMode,
  type OtherPaymentConfirmInput,
  type ReceiptDTO,
} from '@atlease/shared';
import { env } from '../../config/env';
import { canAccessHostel, type MembershipContext } from '../../lib/auth-context';
import { AppError, badRequest, notFound } from '../../lib/errors';
import { idOf } from '../../lib/ids';
import { CashConfirmation } from '../../models/finance';
import { Membership, User } from '../../models/identity';
import { Student } from '../../models/residents';
import { requestOtp, verifyOtp } from '../auth/otp.service';
import { notify } from '../notifications/notify';
import { collectPayment } from './payments';

/*
 * Cash a tenant pays goes to someone: the owner, a warden, a manager... It is only recorded after
 * that person gives the OTP sent to their phone, every time, so no cash is entered without the
 * person who has it agreeing. Used from the app and from the tenant's form link.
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

/** Starts a cash payment: sends the OTP to the person with the cash. */
export async function requestCashPayment(
  m: MembershipContext,
  actorUserId: string,
  studentId: string,
  input: CashRequestInput,
  ip?: string,
): Promise<CashRequestDTO> {
  const { hostelId } = await studentHostel(m, studentId);
  const collector = await collectorFor(m, hostelId, input.collectorId);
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

/** Records the cash once the person who has it confirms with their OTP. */
export async function confirmCashPayment(
  m: MembershipContext,
  actorUserId: string,
  studentId: string,
  input: CashConfirmInput,
): Promise<ReceiptDTO> {
  const { hostelId } = await studentHostel(m, studentId);
  const collector = await collectorFor(m, hostelId, input.collectorId);
  if (!input.confirmationId || !input.otp) throw badRequest(`Enter the OTP sent to ${collector.name}`, 'OTP_REQUIRED');
  const pending = await CashConfirmation.findOne({
    _id: input.confirmationId,
    organizationId: m.organizationId,
    studentId,
    requestedBy: actorUserId,
    other: null,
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

  const receipt = await collectPayment(
    m,
    actorUserId,
    studentId,
    {
      amount: input.amount,
      mode: 'cash',
      remarks: `Cash with ${collector.name}, confirmed by OTP`,
    },
    { collectedBy: collector.userId, allowCash: true },
  );
  await CashConfirmation.updateOne({ _id: pending._id }, { $set: { paymentId: receipt.id } });
  return receipt;
}

/* ------------- paid elsewhere: UPI to another number, cheque... ------------- */

/** The owner who confirms: the person recording it when they are an owner, else the first owner. */
async function confirmingOwner(m: MembershipContext, actorUserId: string) {
  const owners = await Membership.find({ organizationId: m.organizationId, role: 'owner', status: 'active' }).select('userId').sort({ createdAt: 1 }).lean();
  const owner = owners.find((o) => idOf(o.userId) === actorUserId) ?? owners[0];
  const user = owner && (await User.findById(owner.userId).select('name phone').lean());
  if (!owner || !user) throw badRequest('This business has no owner who can confirm the payment', 'OWNER_NOT_FOUND');
  return { membershipId: idOf(owner._id), userId: idOf(owner.userId), name: user.name ?? user.phone, phone: user.phone };
}

/**
 * Starts recording money that did not reach the app or someone's hand. The money went to a person
 * or account we cannot check, so the OTP always goes to the owner.
 */
export async function requestOtherPayment(
  m: MembershipContext,
  actorUserId: string,
  studentId: string,
  input: CollectPaymentInput,
  ip?: string,
): Promise<CashRequestDTO> {
  if (input.mode === 'cash') throw badRequest('Use Cash for money taken in hand.', 'CASH_NEEDS_OTP');
  const paidOn = input.paidOn ?? todayISO();
  if (paidOn > todayISO()) throw badRequest('The payment date cannot be in the future', 'INVALID_DATE');
  await studentHostel(m, studentId);
  const owner = await confirmingOwner(m, actorUserId);
  const otp = await requestOtp(owner.phone, ip);
  const confirmation = await CashConfirmation.create({
    organizationId: m.organizationId,
    studentId,
    amount: input.amount,
    collectorMembershipId: owner.membershipId,
    collectorUserId: owner.userId,
    requestedBy: actorUserId,
    other: { mode: input.mode, paidTo: input.paidTo, reference: input.reference, paidOn, remarks: input.remarks },
    expiresAt: new Date(Date.now() + env.OTP_TTL_SECONDS * 1000),
  });
  // The SMS only has the code, so the app tells the owner what it is for.
  if (owner.userId !== actorUserId) {
    const [student, actor] = await Promise.all([
      Student.findById(studentId).select('name').lean(),
      User.findById(actorUserId).select('name').lean(),
    ]);
    void notify([owner.userId], {
      title: `OTP asked for ${formatINR(input.amount)}`,
      body: `${actor?.name ?? 'Your staff'} is recording ${formatINR(input.amount)} from ${student?.name ?? 'a tenant'}${input.paidTo ? `, paid to ${input.paidTo}` : ''}. Share the OTP only if this is right.`,
      kind: 'payment_otp',
      data: { studentId },
      organizationId: m.organizationId,
    }).catch(() => undefined);
  }
  return {
    confirmationId: idOf(confirmation._id),
    otpRequired: true,
    collectorName: owner.name,
    phoneMasked: maskPhone(owner.phone),
    expiresIn: otp.expiresIn,
  };
}

/** Records it once the owner's OTP is entered, with the details the OTP was asked for. */
export async function confirmOtherPayment(
  m: MembershipContext,
  actorUserId: string,
  studentId: string,
  input: OtherPaymentConfirmInput,
): Promise<ReceiptDTO> {
  await studentHostel(m, studentId);
  const pending = await CashConfirmation.findOne({
    _id: input.confirmationId,
    organizationId: m.organizationId,
    studentId,
    requestedBy: actorUserId,
    usedAt: null,
  }).lean();
  if (!pending?.other || pending.expiresAt < new Date()) {
    throw new AppError(400, 'OTP_EXPIRED', 'This OTP has expired. Please send a new one.');
  }
  const owner = await User.findById(pending.collectorUserId).select('name phone').lean();
  if (!owner) throw new AppError(400, 'OTP_EXPIRED', 'This OTP has expired. Please send a new one.');
  await verifyOtp(owner.phone, input.otp);
  const claimed = await CashConfirmation.updateOne({ _id: pending._id, usedAt: null }, { $set: { usedAt: new Date() } });
  if (claimed.modifiedCount !== 1) throw new AppError(400, 'OTP_EXPIRED', 'This payment was already recorded.');

  const { mode, paidTo, reference, paidOn, remarks } = pending.other;
  const receipt = await collectPayment(m, actorUserId, studentId, {
    amount: pending.amount,
    mode: mode as OfflinePaymentMode,
    paidOn,
    remarks: [remarks, `Confirmed by ${owner.name ?? 'the owner'} with OTP`].filter(Boolean).join(' · '),
    ...(paidTo ? { paidTo } : {}),
    ...(reference ? { reference } : {}),
  });
  await CashConfirmation.updateOne({ _id: pending._id }, { $set: { paymentId: receipt.id } });
  return receipt;
}
