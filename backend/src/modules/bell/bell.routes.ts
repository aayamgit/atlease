/**
 * Hostel Bell: the warden in the office rings tenants on any floor. Their phone rings loudly on
 * the app's alarm channel (even on silent or vibrate) and they answer Coming / OK / Not available;
 * the answer comes back to whoever rang.
 *   /v1/bell…     owner and staff with call.send: ring, and see recent rings with answers
 *   /v1/my/bell…  the tenant: rings they got, and their answer
 */
import {
  BELL_KIND_LABELS,
  BELL_REPLY_LABELS,
  bellReplySchema,
  ringBellSchema,
  type BellCallDTO,
  type BellKind,
  type BellReply,
  type MyBellCallDTO,
  type RingResultDTO,
  type StudentStatus,
} from '@atlease/shared';
import { Router } from 'express';
import type { Types } from 'mongoose';
import { z } from 'zod';
import { canAccessHostel, getAuth, getMembership, hostelScopeFilter } from '../../lib/auth-context';
import { badRequest, notFound } from '../../lib/errors';
import { idOf, idParam } from '../../lib/ids';
import { parse } from '../../lib/validate';
import { requirePermission, requireRole } from '../../middleware/auth';
import { BellCall } from '../../models/bell';
import { DeviceToken, Membership, User } from '../../models/identity';
import { Bed, Hostel } from '../../models/property';
import { Student } from '../../models/residents';
import { notify } from '../notifications/notify';
import { sendPushToUsers } from '../notifications/push.service';

/** Tenants who live in the hostel now and can be rung. */
const RINGABLE_STATUSES: StudentStatus[] = ['active', 'on_leave', 'notice'];

type BellLean = {
  _id: Types.ObjectId;
  hostelId: Types.ObjectId;
  fromUserId: Types.ObjectId;
  fromName: string;
  kind: BellKind;
  message?: string | null;
  createdAt: Date;
  recipients: Array<{
    studentId: Types.ObjectId;
    userId?: Types.ObjectId | null;
    name: string;
    bedLabel?: string | null;
    rang?: boolean;
    reply?: BellReply | null;
    repliedAt?: Date | null;
  }>;
};

const titleOf = (c: { kind: BellKind; message?: string | null }) => (c.kind === 'custom' ? (c.message ?? 'Message') : BELL_KIND_LABELS[c.kind]);

function toDTO(c: BellLean, hostelName: string): BellCallDTO {
  return {
    id: idOf(c._id),
    hostel: { id: idOf(c.hostelId), name: hostelName },
    kind: c.kind,
    title: titleOf(c),
    message: c.message || null,
    fromName: c.fromName,
    createdAt: c.createdAt.toISOString(),
    recipients: c.recipients.map((r) => ({
      studentId: idOf(r.studentId),
      name: r.name,
      bedLabel: r.bedLabel ?? null,
      rang: Boolean(r.rang),
      reply: r.reply ?? null,
      repliedAt: r.repliedAt?.toISOString() ?? null,
    })),
  };
}

/* ---------------------------------- staff ---------------------------------- */

export const bellRouter = Router();
bellRouter.use(requirePermission('call.send'));

/** Rings the chosen tenants, or every tenant of the hostel. */
bellRouter.post('/', async (req, res) => {
  const input = parse(ringBellSchema, req.body);
  const m = getMembership(req);
  if (!canAccessHostel(m, input.hostelId)) throw notFound('Hostel');
  const hostel = await Hostel.findOne({ _id: input.hostelId, organizationId: m.organizationId }).select('name').lean();
  if (!hostel) throw notFound('Hostel');

  const floorBeds = input.floorId
    ? await Bed.find({ organizationId: m.organizationId, hostelId: hostel._id, floorId: input.floorId }).distinct('_id')
    : null;
  const students = await Student.find({
    organizationId: m.organizationId,
    hostelId: hostel._id,
    status: { $in: RINGABLE_STATUSES },
    ...(input.studentIds ? { _id: { $in: input.studentIds } } : {}),
    ...(floorBeds ? { currentBedId: { $in: floorBeds } } : {}),
  })
    .select('name currentBedId')
    .lean();
  if (students.length === 0) throw badRequest('No tenant to ring', 'NO_TENANTS');

  const [beds, logins, me] = await Promise.all([
    Bed.find({ _id: { $in: students.flatMap((s) => (s.currentBedId ? [s.currentBedId] : [])) } }).select('label').lean(),
    Membership.find({ organizationId: m.organizationId, role: 'student', status: 'active', studentId: { $in: students.map((s) => s._id) } })
      .select('userId studentId')
      .lean(),
    User.findById(getAuth(req).userId).select('name phone').lean(),
  ]);
  const bedLabel = new Map(beds.map((b) => [idOf(b._id), b.label]));
  const userOf = new Map(logins.map((l) => [idOf(l.studentId!), l.userId]));
  const fromName = me?.name || 'Warden';

  const call = await BellCall.create({
    organizationId: m.organizationId,
    hostelId: hostel._id,
    fromUserId: getAuth(req).userId,
    fromName,
    kind: input.kind,
    message: input.message || undefined,
    recipients: students.map((s) => ({
      studentId: s._id,
      userId: userOf.get(idOf(s._id)),
      name: s.name,
      bedLabel: s.currentBedId ? bedLabel.get(idOf(s.currentBedId)) : undefined,
    })),
  });

  const title = `🔔 ${titleOf(input)}`;
  const body = input.kind === 'custom' ? `${fromName}, ${hostel.name}` : `${input.message ? `${input.message} · ` : ''}${fromName}, ${hostel.name}`;
  const userIds = logins.map((l) => idOf(l.userId));
  const push = userIds.length
    ? await sendPushToUsers(userIds, { title, body, ring: true, data: { kind: 'hostel_bell', callId: idOf(call._id) } })
    : { enabled: true, sent: 0, failed: 0, reachedUserIds: [] };
  const reached = new Set(push.reachedUserIds);
  for (const r of call.recipients) r.rang = Boolean(r.userId && reached.has(idOf(r.userId)));
  await call.save();

  const rang = call.recipients.filter((r) => r.rang).length;
  // Tenants with no phone registered for notifications: never opened the app, or said no.
  const withPhone = new Set((await DeviceToken.find({ userId: { $in: userIds } }).distinct('userId')).map((id) => String(id)));
  const data: RingResultDTO = {
    call: toDTO(call.toObject() as unknown as BellLean, hostel.name),
    rang,
    noApp: call.recipients.filter((r) => !r.userId || !withPhone.has(idOf(r.userId))).length,
    pushEnabled: push.enabled,
  };
  res.status(201).json({ data });
});

/** Recent rings in the hostels this person may see, newest first, with every answer. */
bellRouter.get('/', async (req, res) => {
  const { hostelId } = parse(z.object({ hostelId: z.string().optional() }), req.query);
  const m = getMembership(req);
  if (hostelId && !canAccessHostel(m, hostelId)) throw notFound('Hostel');
  const calls = await BellCall.find({ ...hostelScopeFilter(m), ...(hostelId ? { hostelId } : {}) })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
  const hostels = await Hostel.find({ _id: { $in: calls.map((c) => c.hostelId) } }).select('name').lean();
  const name = new Map(hostels.map((h) => [idOf(h._id), h.name]));
  res.json({ data: (calls as unknown as BellLean[]).map((c) => toDTO(c, name.get(idOf(c.hostelId)) ?? '')) });
});

/* ---------------------------------- tenant --------------------------------- */

export const myBellRouter = Router();
myBellRouter.use(requireRole('student'));

/** Rings this tenant got, newest first. */
myBellRouter.get('/', async (req, res) => {
  const m = getMembership(req);
  if (!m.studentId) throw notFound('Tenant');
  const calls = (await BellCall.find({ organizationId: m.organizationId, 'recipients.studentId': m.studentId })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean()) as unknown as BellLean[];
  const hostels = await Hostel.find({ _id: { $in: calls.map((c) => c.hostelId) } }).select('name').lean();
  const name = new Map(hostels.map((h) => [idOf(h._id), h.name]));
  const data: MyBellCallDTO[] = calls.map((c) => ({
    id: idOf(c._id),
    kind: c.kind,
    title: titleOf(c),
    message: c.message || null,
    fromName: c.fromName,
    hostelName: name.get(idOf(c.hostelId)) ?? '',
    createdAt: c.createdAt.toISOString(),
    reply: c.recipients.find((r) => idOf(r.studentId) === m.studentId)?.reply ?? null,
  }));
  res.json({ data });
});

/** The tenant's answer; it goes back to whoever rang. Answering again changes it. */
myBellRouter.post('/:callId/reply', async (req, res) => {
  const { reply } = parse(bellReplySchema, req.body);
  const m = getMembership(req);
  const call = await BellCall.findOne({ _id: idParam(req.params.callId, 'Ring'), organizationId: m.organizationId, 'recipients.studentId': m.studentId });
  const me = call?.recipients.find((r) => idOf(r.studentId) === m.studentId);
  if (!call || !me) throw notFound('Ring');
  me.reply = reply;
  me.repliedAt = new Date();
  await call.save();
  await notify([call.fromUserId], {
    title: `${me.name}: ${BELL_REPLY_LABELS[reply]}`,
    body: `${titleOf(call as unknown as BellLean)}${me.bedLabel ? ` · Room ${me.bedLabel}` : ''}`,
    kind: 'hostel_bell_reply',
    data: { callId: idOf(call._id) },
    organizationId: m.organizationId,
  });
  res.json({ data: { reply } });
});
