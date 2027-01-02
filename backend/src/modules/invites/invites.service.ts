import {
  INVITE_TTL_DAYS,
  maskPhone,
  type CreatedInviteDTO,
  type CreateInviteInput,
  type InviteDTO,
  type InviteLinkDTO,
  type PublicInviteDTO,
  type StudentDocumentKind,
  type SubmitInviteInput,
  type UpdateInviteInput,
} from '@atlease/shared';
import { env } from '../../config/env';
import { loadMembershipContext, type MembershipContext } from '../../lib/auth-context';
import { randomToken, sha256 } from '../../lib/crypto';
import { withTransaction } from '../../lib/db';
import { logger } from '../../lib/logger';
import { AppError, badRequest, conflict, notFound } from '../../lib/errors';
import { idOf } from '../../lib/ids';
import { sniffDocumentType, storage, storageKey } from '../../lib/storage';
import { AdmissionInvite, type AdmissionInviteDoc } from '../../models/invites';
import { Bed, Hostel, Room, type HostelDoc } from '../../models/property';
import { Student } from '../../models/residents';
import { requestOtp, verifyOtp } from '../auth/otp.service';
import { admitStudent } from '../students/students.service';
import { sendWhatsAppTemplate, whatsappReady } from '../notifications/whatsapp';
import { notify } from '../notifications/notify';

type InviteLike = Pick<
  AdmissionInviteDoc,
  '_id' | 'hostelId' | 'name' | 'phone' | 'admissionDate' | 'monthlyRent' | 'status' | 'expiresAt' | 'createdAt' | 'studentId'
>;

export const inviteUrl = (token: string) => `${env.PUBLIC_WEB_URL.replace(/\/$/, '')}/join/${token}`;

const inviteMessage = (name: string, hostelName: string, link: string) =>
  `Hi ${name}, your bed at ${hostelName} is reserved. Fill in your admission form here: ${link} (valid for ${INVITE_TTL_DAYS} days)`;

function toInviteDTO(invite: InviteLike, bed: { id: string; label: string }): InviteDTO {
  return {
    id: idOf(invite._id),
    hostelId: idOf(invite.hostelId),
    name: invite.name,
    phone: invite.phone,
    bed,
    admissionDate: invite.admissionDate,
    monthlyRent: invite.monthlyRent ?? null,
    status: invite.status,
    expiresAt: invite.expiresAt.toISOString(),
    createdAt: invite.createdAt.toISOString(),
    studentId: invite.studentId ? idOf(invite.studentId) : null,
  };
}

/** Frees a bed kept for an invite, if it is still kept for it. */
async function releaseHold(inviteId: AdmissionInviteDoc['_id']) {
  await Bed.updateMany({ heldForInviteId: inviteId, status: 'reserved' }, { $set: { status: 'available', heldForInviteId: null }, $unset: { note: 1 } });
}

/** Marks pending invites past their date as expired and frees their beds. */
export async function expireOldInvites(filter: Record<string, unknown> = {}) {
  const expired = await AdmissionInvite.find({ ...filter, status: 'pending', expiresAt: { $lte: new Date() } }).select('_id').lean();
  for (const invite of expired) {
    await AdmissionInvite.updateOne({ _id: invite._id, status: 'pending' }, { $set: { status: 'expired' } });
    await releaseHold(invite._id);
  }
}

/**
 * Keeps a vacant bed for a new tenant and makes the link to their admission form. The link's
 * secret is returned once; only its hash is stored.
 */
export async function createInvite(
  m: MembershipContext,
  actorUserId: string,
  hostel: HostelDoc,
  input: CreateInviteInput,
): Promise<CreatedInviteDTO> {
  if (hostel.status !== 'active') throw conflict('This hostel is archived', 'HOSTEL_ARCHIVED');
  const token = randomToken();

  const { invite, bedLabel } = await withTransaction(async (session) => {
    const bed = await Bed.findOne({ _id: input.bedId, hostelId: hostel._id, deletedAt: null }).session(session);
    if (!bed) throw notFound('Bed');
    const room = await Room.findById(bed.roomId).session(session);
    if (!room || room.status !== 'active') throw conflict('This room is closed for allotment', 'ROOM_NOT_ACTIVE');

    const [created] = await AdmissionInvite.create(
      [
        {
          organizationId: hostel.organizationId,
          hostelId: hostel._id,
          bedId: bed._id,
          name: input.name,
          phone: input.phone,
          admissionDate: input.admissionDate,
          expectedCheckoutDate: input.expectedCheckoutDate,
          monthlyRent: input.monthlyRent,
          cautionMoney: input.cautionMoney,
          extraAmount: input.extraAmount ?? 0,
          formOnly: input.formOnly ?? false,
          tokenHash: sha256(token),
          expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000),
          createdBy: actorUserId,
          membershipId: m.id,
        },
      ],
      { session },
    );
    if (!created) throw new Error('Invite was not created');
    // Keep the bed only if it is still free: two links for one bed cannot both win.
    // A vacant bed, or one the owner kept by hand (no admission or link behind it).
    const held = await Bed.updateOne(
      {
        _id: bed._id,
        deletedAt: null,
        $or: [{ status: 'available' }, { status: 'reserved', currentStudentId: null, heldForInviteId: null }],
      },
      { $set: { status: 'reserved', heldForInviteId: created._id, note: `Admission link sent to ${input.name}` } },
      { session },
    );
    if (held.modifiedCount !== 1) throw conflict('This bed is not available', 'BED_NOT_AVAILABLE');
    return { invite: created, bedLabel: bed.label };
  });

  const link = inviteUrl(token);
  return {
    ...toInviteDTO(invite, { id: idOf(invite.bedId), label: bedLabel }),
    link,
    message: inviteMessage(input.name, hostel.name, link),
    whatsappReady: whatsappReady(),
  };
}

/**
 * Sends an admission link on WhatsApp with the approved template: "Hi {{1}}, your bed at {{2}} is
 * reserved…" and a button to the form. Only the one who has the link's code can send it.
 */
export async function sendInviteOnWhatsApp(hostel: HostelDoc, inviteId: string, token: string): Promise<{ queued: boolean }> {
  const invite = await AdmissionInvite.findOne({ _id: inviteId, hostelId: hostel._id }).lean();
  if (!invite || invite.tokenHash !== sha256(token)) throw notFound('Admission link');
  if (invite.status !== 'pending' || invite.expiresAt.getTime() < Date.now()) {
    throw conflict('This link is no longer open. Make a new one.', 'INVITE_CLOSED');
  }
  await sendWhatsAppTemplate(invite.phone, { name: env.WHATSAPP_FORM_TEMPLATE, body: [invite.name, hostel.name], button: token });
  return { queued: true };
}

/**
 * Corrects an open link and/or sends a new one. A new link replaces the old one (only its hash is
 * stored, so the old one cannot be sent again). With a new number the papers already uploaded are
 * dropped: they came from whoever had the wrong number.
 */
async function changeInvite(hostel: HostelDoc, inviteId: string, changes: UpdateInviteInput | null): Promise<InviteLinkDTO> {
  const old = await AdmissionInvite.findOne({ _id: inviteId, hostelId: hostel._id }).lean();
  if (!old) throw notFound('Admission link');
  const closed = () => conflict('The form is already filled in, or the link is closed. Refresh the list.', 'INVITE_CLOSED');
  if (old.status !== 'pending' || old.expiresAt <= new Date()) throw closed();

  const newPhone = changes !== null && changes.phone !== old.phone;
  const token = changes === null || newPhone ? randomToken() : null;
  const invite = await AdmissionInvite.findOneAndUpdate(
    { _id: old._id, status: 'pending', tokenHash: old.tokenHash },
    {
      $set: {
        ...changes,
        ...(token ? { tokenHash: sha256(token), expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000) } : {}),
        ...(newPhone ? { documents: [] } : {}),
      },
    },
    { returnDocument: 'after' },
  ).lean();
  if (!invite) throw closed();
  if (newPhone) {
    for (const d of old.documents) await storage.delete(d.key).catch((err: unknown) => logger.warn({ err }, 'Old invite paper not deleted'));
  }
  if (invite.name !== old.name) {
    await Bed.updateOne({ _id: invite.bedId, heldForInviteId: invite._id }, { $set: { note: `Admission link sent to ${invite.name}` } });
  }
  const bed = await Bed.findById(invite.bedId).select('label').lean();
  const dto = toInviteDTO(invite, { id: idOf(invite.bedId), label: bed?.label ?? '' });
  if (!token) return { invite: dto, fresh: null };

  // If WhatsApp fails the new link still works, and the app offers to share it another way.
  const sentOnWhatsApp = await sendInviteOnWhatsApp(hostel, idOf(invite._id), token).then(
    () => true,
    (err: unknown) => {
      logger.warn({ err, inviteId }, 'Admission link was not sent on WhatsApp');
      return false;
    },
  );
  const link = inviteUrl(token);
  return { invite: dto, fresh: { link, message: inviteMessage(invite.name, hostel.name, link), sentOnWhatsApp } };
}

export const updateInvite = (hostel: HostelDoc, inviteId: string, input: UpdateInviteInput) => changeInvite(hostel, inviteId, input);
export const resendInvite = (hostel: HostelDoc, inviteId: string) => changeInvite(hostel, inviteId, null);

export async function listInvites(hostel: HostelDoc): Promise<InviteDTO[]> {
  await expireOldInvites({ hostelId: hostel._id });
  const invites = await AdmissionInvite.find({ hostelId: hostel._id, status: 'pending' }).sort({ createdAt: -1 }).lean();
  const beds = await Bed.find({ _id: { $in: invites.map((i) => i.bedId) } }).select('label').lean();
  const labelOf = new Map(beds.map((b) => [idOf(b._id), b.label]));
  return invites.map((i) => toInviteDTO(i, { id: idOf(i.bedId), label: labelOf.get(idOf(i.bedId)) ?? '' }));
}

export async function cancelInvite(hostel: HostelDoc, inviteId: string): Promise<void> {
  const invite = await AdmissionInvite.findOneAndUpdate(
    { _id: inviteId, hostelId: hostel._id, status: 'pending' },
    { $set: { status: 'cancelled' } },
  );
  if (!invite) throw notFound('Admission link');
  await releaseHold(invite._id);
}

/* ------------------------------ for the tenant ----------------------------- */

async function inviteByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw notFound('Admission link');
  const invite = await AdmissionInvite.findOne({ tokenHash: sha256(token) });
  if (!invite) throw notFound('Admission link');
  if (invite.status === 'pending' && invite.expiresAt <= new Date()) {
    await expireOldInvites({ _id: invite._id });
    invite.status = 'expired';
  }
  return invite;
}

function assertOpen(invite: AdmissionInviteDoc) {
  if (invite.status === 'submitted') throw new AppError(409, 'INVITE_USED', 'This form has already been filled in.');
  if (invite.status !== 'pending') {
    throw new AppError(410, 'INVITE_CLOSED', 'This link has expired or was cancelled. Please ask your hostel for a new one.');
  }
}

export async function getPublicInvite(token: string): Promise<PublicInviteDTO> {
  const invite = await inviteByToken(token);
  const [hostel, bed] = await Promise.all([
    Hostel.findById(invite.hostelId).select('name category address').lean(),
    Bed.findById(invite.bedId).select('label').lean(),
  ]);
  if (!hostel) throw notFound('Admission link');
  return {
    status: invite.status,
    name: invite.name,
    phoneMasked: maskPhone(invite.phone),
    hostel: { name: hostel.name, category: hostel.category, city: hostel.address?.city ?? null },
    bedLabel: bed?.label ?? '',
    admissionDate: invite.admissionDate,
    expiresAt: invite.expiresAt.toISOString(),
    documents: invite.documents.map((d) => d.kind),
    formOnly: invite.formOnly ?? false,
  };
}

/** Sends the OTP to the number the hostel entered, so only that person can fill the form. */
export async function sendInviteOtp(token: string, ip?: string) {
  const invite = await inviteByToken(token);
  assertOpen(invite);
  return { ...(await requestOtp(invite.phone, ip)), phoneMasked: maskPhone(invite.phone) };
}

/**
 * Stores one photo or paper for the form (a new one of the same kind replaces the old). The file
 * stays with the link until the form is submitted, then it moves to the student.
 */
export async function uploadInviteDocument(token: string, kind: StudentDocumentKind, body: unknown): Promise<StudentDocumentKind[]> {
  const invite = await inviteByToken(token);
  assertOpen(invite);
  if (!storage.isConfigured()) throw new AppError(503, 'STORAGE_NOT_CONFIGURED', 'File upload is not set up on this server yet.');
  if (!Buffer.isBuffer(body) || body.length === 0) throw badRequest('Send a photo or a PDF of up to 5 MB', 'INVALID_FILE');
  const contentType = sniffDocumentType(body);
  if (!contentType) throw badRequest('This file is not a photo (JPEG, PNG, WebP) or a PDF', 'INVALID_FILE');

  const ext = contentType === 'application/pdf' ? 'pdf' : contentType === 'image/jpeg' ? 'jpg' : contentType.slice('image/'.length);
  const key = storageKey(`students/${idOf(invite.organizationId)}/invite-${idOf(invite._id)}/${kind}-${randomToken().slice(0, 12)}.${ext}`);
  await storage.put(key, body, contentType);
  const old = invite.documents.filter((d) => d.kind === kind);
  await AdmissionInvite.updateOne(
    { _id: invite._id },
    { $pull: { documents: { kind } } },
  );
  await AdmissionInvite.updateOne(
    { _id: invite._id },
    { $push: { documents: { kind, key, contentType, size: body.length } } },
  );
  for (const d of old) await storage.delete(d.key);
  const fresh = await AdmissionInvite.findById(invite._id).select('documents').lean();
  return (fresh?.documents ?? []).map((d) => d.kind);
}

/** Checks the OTP and admits the tenant to the kept bed with the details they entered. */
export async function submitInvite(token: string, input: SubmitInviteInput): Promise<{ hostelName: string }> {
  const invite = await inviteByToken(token);
  assertOpen(invite);
  await verifyOtp(invite.phone, input.code);

  const [hostel, m] = await Promise.all([
    Hostel.findById(invite.hostelId),
    loadMembershipContext(idOf(invite.membershipId), idOf(invite.createdBy)),
  ]);
  if (!hostel || !m) {
    throw new AppError(410, 'INVITE_CLOSED', 'This link is no longer valid. Please ask your hostel for a new one.');
  }
  const student = await admitStudent(
    m,
    idOf(invite.createdBy),
    hostel,
    {
      student: { ...input.student, phone: invite.phone },
      bedId: idOf(invite.bedId),
      admissionDate: invite.admissionDate,
      ...(invite.expectedCheckoutDate ? { expectedCheckoutDate: invite.expectedCheckoutDate } : {}),
      ...(invite.monthlyRent !== undefined && invite.monthlyRent !== null ? { monthlyRent: invite.monthlyRent } : {}),
      ...(invite.cautionMoney !== undefined && invite.cautionMoney !== null ? { cautionMoney: invite.cautionMoney } : {}),
      billing: { billingCycle: 'monthly', admissionFee: invite.extraAmount ?? 0, recurringCharges: [] },
    },
    { inviteId: invite._id },
  );
  await AdmissionInvite.updateOne(
    { _id: invite._id },
    { $set: { status: 'submitted', studentId: student.id, submittedAt: new Date() } },
  );
  if (invite.formOnly) await Student.updateOne({ _id: student.id }, { $set: { autoRemindersPaused: true } });
  // Whoever sent the link hears that the form is in.
  await notify([invite.createdBy], {
    title: `${student.name} filled the admission form`,
    body: `Bed ${student.bedLabel ?? ''} at ${hostel.name}. The admission is done; check the details${invite.formOnly ? '' : ' and take the first payment'}.`,
    kind: 'admission',
    data: { studentId: student.id },
    organizationId: invite.organizationId,
  });
  // The uploaded photos and papers now belong to the student (the files stay where they are).
  if (invite.documents.length > 0) {
    const kinds = invite.documents.map((d) => d.kind);
    await Student.updateOne({ _id: student.id }, { $pull: { documents: { kind: { $in: kinds } } } });
    await Student.updateOne(
      { _id: student.id },
      { $push: { documents: { $each: invite.documents.map((d) => ({ kind: d.kind, key: d.key, contentType: d.contentType, size: d.size })) } } },
    );
  }
  await Bed.updateOne({ _id: invite.bedId }, { $unset: { note: 1 } });
  return { hostelName: hostel.name };
}
