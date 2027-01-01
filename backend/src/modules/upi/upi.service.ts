import {
  formatINR,
  type ReceiptDTO,
  type UpiClaimDTO,
  type UpiClaimStateDTO,
  type UpiDirectDTO,
  type UpiDirectInput,
} from '@atlease/shared';
import { canAccessHostel, type MembershipContext } from '../../lib/auth-context';
import { randomToken } from '../../lib/crypto';
import { AppError, badRequest, conflict, notFound } from '../../lib/errors';
import { idOf, isDuplicateKeyError } from '../../lib/ids';
import { sniffImageType, storage, storageKey } from '../../lib/storage';
import { UpiClaim } from '../../models/finance';
import { Membership } from '../../models/identity';
import { Bed, Hostel, Room } from '../../models/property';
import { Student } from '../../models/residents';
import type { PayContext } from '../billing/payment-page';
import { collectPayment } from '../billing/payments';
import { getStudentAccount } from '../billing/queries';
import { notify } from '../notifications/notify';

const REJECTED_SHOWN_MS = 7 * 86_400_000;

/* ------------------------------ super admin ------------------------------- */

export async function getHostelUpi(organizationId: string, hostelId: string): Promise<UpiDirectInput | null> {
  const hostel = await Hostel.findOne({ _id: hostelId, organizationId }).select('upi').lean();
  if (!hostel) throw notFound('Hostel');
  const upi = hostel.upi;
  return upi?.vpa && upi.payeeName ? { vpa: upi.vpa, payeeName: upi.payeeName, qr: upi.qr ?? '', phone: upi.phone ?? '', enabled: Boolean(upi.enabled) } : null;
}

export async function saveHostelUpi(organizationId: string, hostelId: string, input: UpiDirectInput): Promise<UpiDirectInput | null> {
  await Hostel.updateOne({ _id: hostelId, organizationId }, { $set: { upi: input } });
  return getHostelUpi(organizationId, hostelId);
}

/* ------------------------------ tenant's page ----------------------------- */

async function bedOf(studentId: string) {
  const bed = await Bed.findOne({ currentStudentId: studentId, deletedAt: null }).select('label roomId').lean();
  const room = bed ? await Room.findById(bed.roomId).select('number').lean() : null;
  return { label: bed?.label ?? null, room: room?.number ?? null };
}

/** The hostel's UPI ID for this tenant, when paying straight to it is on. */
export async function upiFor(ctx: Pick<PayContext, 'm' | 'studentId' | 'hostelId'>): Promise<UpiDirectDTO | null> {
  const upi = await getHostelUpi(ctx.m.organizationId, ctx.hostelId);
  if (!upi?.enabled) return null;
  const [student, bed] = await Promise.all([Student.findById(ctx.studentId).select('name payUrl').lean(), bedOf(ctx.studentId)]);
  const first = student?.name.trim().split(/\s+/)[0] ?? 'Rent';
  // Some UPI apps refuse notes with symbols.
  const note = [first, bed.room].filter(Boolean).join(' ').replace(/[^\p{L}\p{M}\p{N} ]/gu, '').slice(0, 40);
  return { vpa: upi.vpa, payeeName: upi.payeeName, note, phone: upi.phone || null, payUrl: student?.payUrl || null, qr: upi.qr || null };
}

/** What the page says about the tenant's last "I have paid": waiting, or not found by the owner. */
export async function claimStateFor(studentId: string): Promise<UpiClaimStateDTO | null> {
  const last = await UpiClaim.findOne({ studentId }).sort({ createdAt: -1 }).lean();
  if (!last || (last.status !== 'pending' && last.status !== 'rejected')) return null;
  if (last.status === 'rejected' && Date.now() - last.updatedAt.getTime() > REJECTED_SHOWN_MS) return null;
  return { status: last.status, amount: last.amount, createdAt: last.createdAt.toISOString(), hasScreenshot: Boolean(last.screenshot?.key) };
}

/** The tenant says they paid everything they owe. Nothing is recorded as paid until the owner approves. */
export async function createClaim(ctx: PayContext): Promise<UpiClaimStateDTO> {
  const upi = await upiFor(ctx);
  if (!upi) throw conflict('This hostel does not take UPI payments on this page', 'UPI_NOT_ON');
  const account = await getStudentAccount(ctx.m.organizationId, ctx.studentId);
  if (account.outstanding <= 0) throw badRequest('There is nothing to pay right now', 'NOTHING_TO_PAY');
  try {
    await UpiClaim.create({
      organizationId: ctx.m.organizationId,
      hostelId: ctx.hostelId,
      studentId: ctx.studentId,
      amount: account.outstanding,
      note: upi.note,
    });
  } catch (err) {
    // Pressed twice: the first one is already waiting.
    if (!isDuplicateKeyError(err)) throw err;
    return (await claimStateFor(ctx.studentId))!;
  }
  const [student, bed, owners] = await Promise.all([
    Student.findById(ctx.studentId).select('name').lean(),
    bedOf(ctx.studentId),
    Membership.find({ organizationId: ctx.m.organizationId, role: 'owner', status: 'active' }).select('userId').lean(),
  ]);
  await notify(
    owners.map((o) => o.userId),
    {
      title: `Check your bank: ${formatINR(account.outstanding)}`,
      body: `${student?.name ?? 'A tenant'}${bed.room ? `, Room ${bed.room},` : ''} says they paid ${formatINR(account.outstanding)} by UPI (note "${upi.note}"). Check your bank, then approve it on the website: Dashboard > UPI payments.`,
      kind: 'upi_claim',
      data: { studentId: ctx.studentId },
      organizationId: ctx.m.organizationId,
    },
  );
  return (await claimStateFor(ctx.studentId))!;
}

/** Pressed by mistake: the tenant has not paid. */
export async function cancelClaim(ctx: PayContext): Promise<void> {
  await UpiClaim.updateOne({ studentId: ctx.studentId, status: 'pending' }, { $set: { status: 'cancelled' } });
}

export async function addScreenshot(ctx: PayContext, body: unknown): Promise<UpiClaimStateDTO> {
  if (!storage.isConfigured()) throw new AppError(503, 'STORAGE_NOT_CONFIGURED', 'Photo upload is not set up on this server yet.');
  const contentType = Buffer.isBuffer(body) && body.length > 0 ? sniffImageType(body) : null;
  if (!Buffer.isBuffer(body) || !contentType) throw badRequest('Choose a screenshot (JPEG, PNG or WebP) of up to 5 MB', 'INVALID_FILE');
  const claim = await UpiClaim.findOne({ studentId: ctx.studentId, status: 'pending' }).lean();
  if (!claim) throw conflict('Press "I have paid" first', 'NO_CLAIM');
  const ext = contentType === 'image/jpeg' ? 'jpg' : contentType.slice('image/'.length);
  const key = storageKey(`upi-claims/${ctx.m.organizationId}/${idOf(claim._id)}-${randomToken().slice(0, 12)}.${ext}`);
  await storage.put(key, body, contentType);
  await UpiClaim.updateOne({ _id: claim._id }, { $set: { screenshot: { key, contentType } } });
  if (claim.screenshot?.key) await storage.delete(claim.screenshot.key);
  return (await claimStateFor(ctx.studentId))!;
}

/* ---------------------------------- owner --------------------------------- */

export async function listPendingClaims(m: MembershipContext): Promise<UpiClaimDTO[]> {
  const claims = await UpiClaim.find({
    organizationId: m.organizationId,
    status: 'pending',
    ...(m.hostelAccess === 'all' ? {} : { hostelId: { $in: m.hostelIds } }),
  })
    .sort({ createdAt: 1 })
    .limit(200)
    .lean();
  return Promise.all(
    claims.map(async (c) => {
      const studentId = idOf(c.studentId);
      const [student, hostel, bed, account] = await Promise.all([
        Student.findById(c.studentId).select('name phone').lean(),
        Hostel.findById(c.hostelId).select('name').lean(),
        bedOf(studentId),
        getStudentAccount(m.organizationId, studentId),
      ]);
      return {
        id: idOf(c._id),
        studentId,
        studentName: student?.name ?? '',
        phone: student?.phone ?? '',
        hostelName: hostel?.name ?? '',
        bedLabel: bed.label,
        note: c.note,
        amount: c.amount,
        outstanding: account.outstanding,
        hasScreenshot: Boolean(c.screenshot?.key),
        createdAt: c.createdAt.toISOString(),
      };
    }),
  );
}

async function claimForOwner(m: MembershipContext, claimId: string) {
  const claim = await UpiClaim.findOne({ _id: claimId, organizationId: m.organizationId }).lean();
  if (!claim || !canAccessHostel(m, idOf(claim.hostelId))) throw notFound('Payment');
  return claim;
}

export async function claimScreenshot(m: MembershipContext, claimId: string): Promise<{ key: string; contentType: string }> {
  const { screenshot } = await claimForOwner(m, claimId);
  if (!screenshot?.key || !screenshot.contentType) throw notFound('Screenshot');
  return { key: screenshot.key, contentType: screenshot.contentType };
}

const alreadyDecided = () => conflict('This payment was already approved, rejected or cancelled', 'CLAIM_DECIDED');

/** The owner saw the money in the bank: record it and send the receipt. */
export async function approveClaim(m: MembershipContext, actorUserId: string, claimId: string): Promise<ReceiptDTO> {
  const claim = await claimForOwner(m, claimId);
  // Taken first, so pressing twice (or on two phones) cannot make two receipts.
  const taken = await UpiClaim.updateOne({ _id: claim._id, status: 'pending' }, { $set: { status: 'approved', decidedBy: actorUserId } });
  if (taken.modifiedCount !== 1) throw alreadyDecided();
  let receipt: ReceiptDTO;
  try {
    receipt = await collectPayment(m, actorUserId, idOf(claim.studentId), {
      amount: claim.amount,
      mode: 'upi',
      remarks: `Paid to the hostel's UPI ID, note "${claim.note}", approved by the owner`,
    });
  } catch (err) {
    await UpiClaim.updateOne({ _id: claim._id }, { $set: { status: 'pending' }, $unset: { decidedBy: 1 } });
    throw err;
  }
  await UpiClaim.updateOne({ _id: claim._id }, { $set: { paymentId: receipt.id } });
  return receipt;
}

/** The money is not in the bank. The bill stays unpaid and the tenant's page says so. */
export async function rejectClaim(m: MembershipContext, actorUserId: string, claimId: string): Promise<void> {
  const claim = await claimForOwner(m, claimId);
  const done = await UpiClaim.updateOne({ _id: claim._id, status: 'pending' }, { $set: { status: 'rejected', decidedBy: actorUserId } });
  if (done.modifiedCount !== 1) throw alreadyDecided();
}
