/**
 * Complaints: a tenant writes to the owner or a staff member they choose, and the two talk in a
 * thread until it is resolved. Each new message notifies the other side.
 *   /v1/my/complaints…  the tenant
 *   /v1/complaints…     owner and staff: complaints sent to them, or all in their hostels with
 *                       complaint.manage
 *   /v1/notifications   anyone signed in: their notification list
 */
import {
  complaintListQuerySchema,
  complaintMessageSchema,
  COMPLAINT_CATEGORY_LABELS,
  createComplaintSchema,
  ROLE_LABELS,
  STAFF_ROLES,
  type ComplaintCategory,
  type ComplaintDetailDTO,
  type ComplaintDTO,
  type ComplaintPersonDTO,
  type ComplaintStatus,
  type Role,
} from '@atlease/shared';
import { Router } from 'express';
import { z } from 'zod';
import { canAccessHostel, getAuth, getMembership, type MembershipContext } from '../../lib/auth-context';
import { badRequest, notFound } from '../../lib/errors';
import { idOf, idParam } from '../../lib/ids';
import { parse } from '../../lib/validate';
import { requireRole } from '../../middleware/auth';
import type { Types } from 'mongoose';
import { Complaint, type ComplaintDoc } from '../../models/complaints';
import { Membership, User } from '../../models/identity';
import { Bed, Hostel } from '../../models/property';
import { Student } from '../../models/residents';
import { StaffProfile } from '../../models/staff';
import { listNotifications, markNotificationsRead, notify } from '../notifications/notify';

type ComplaintLean = {
  _id: Types.ObjectId;
  hostelId: Types.ObjectId;
  studentId: Types.ObjectId;
  assigneeMembershipId: Types.ObjectId;
  category: ComplaintCategory;
  status: ComplaintStatus;
  messages: Array<{ _id: Types.ObjectId; authorUserId: Types.ObjectId; from: 'tenant' | 'staff'; text: string; at: Date }>;
  createdAt: Date;
  resolvedAt?: Date | null;
};
const lean = (c: ComplaintDoc) => c.toObject() as unknown as ComplaintLean;

/** Names, titles and labels for a set of complaints, as the given user sees them. */
async function toDTOs(complaints: ComplaintLean[], viewerUserId: string): Promise<ComplaintDetailDTO[]> {
  const memberships = await Membership.find({ _id: { $in: complaints.map((c) => c.assigneeMembershipId) } })
    .select('userId role')
    .lean();
  const authorIds = complaints.flatMap((c) => c.messages.map((m) => m.authorUserId));
  const [users, students, hostels, profiles] = await Promise.all([
    User.find({ _id: { $in: [...memberships.map((m) => m.userId), ...authorIds] } }).select('name phone').lean(),
    Student.find({ _id: { $in: complaints.map((c) => c.studentId) } }).select('name currentBedId').lean(),
    Hostel.find({ _id: { $in: complaints.map((c) => c.hostelId) } }).select('name').lean(),
    StaffProfile.find({ membershipId: { $in: memberships.map((m) => m._id) } }).select('membershipId designation').lean(),
  ]);
  const beds = await Bed.find({ _id: { $in: students.flatMap((s) => (s.currentBedId ? [s.currentBedId] : [])) } }).select('label').lean();
  const userName = new Map(users.map((u) => [idOf(u._id), u.name ?? u.phone]));
  const membership = new Map(memberships.map((m) => [idOf(m._id), m]));
  const designation = new Map(profiles.map((p) => [idOf(p.membershipId), p.designation]));
  const student = new Map(students.map((s) => [idOf(s._id), s]));
  const hostelName = new Map(hostels.map((h) => [idOf(h._id), h.name]));
  const bedLabel = new Map(beds.map((b) => [idOf(b._id), b.label]));

  return complaints.map((c) => {
    const m = membership.get(idOf(c.assigneeMembershipId));
    const s = student.get(idOf(c.studentId));
    const last = c.messages[c.messages.length - 1];
    return {
      id: idOf(c._id),
      category: c.category,
      status: c.status,
      hostel: { id: idOf(c.hostelId), name: hostelName.get(idOf(c.hostelId)) ?? '' },
      tenant: { id: idOf(c.studentId), name: s?.name ?? 'Tenant', bedLabel: s?.currentBedId ? (bedLabel.get(idOf(s.currentBedId)) ?? null) : null },
      assignee: {
        id: idOf(c.assigneeMembershipId),
        name: m ? (userName.get(idOf(m.userId)) ?? '') : '',
        title: (m && designation.get(idOf(m._id))) || (m ? ROLE_LABELS[m.role as Role] : ''),
      },
      lastMessage: { text: last?.text ?? '', at: (last?.at ?? c.createdAt).toISOString(), from: last?.from ?? 'tenant' },
      messageCount: c.messages.length,
      createdAt: c.createdAt.toISOString(),
      resolvedAt: c.resolvedAt?.toISOString() ?? null,
      messages: c.messages.map((msg) => ({
        id: idOf(msg._id),
        from: msg.from,
        authorName: userName.get(idOf(msg.authorUserId)) ?? '',
        text: msg.text,
        at: msg.at.toISOString(),
        mine: idOf(msg.authorUserId) === viewerUserId,
      })),
    };
  });
}

const summary = ({ messages: _m, ...rest }: ComplaintDetailDTO): ComplaintDTO => rest;
const short = (text: string) => (text.length > 120 ? `${text.slice(0, 117)}...` : text);

/* ---------------------------------- tenant --------------------------------- */

export const tenantComplaintsRouter = Router();
tenantComplaintsRouter.use(requireRole('student'));

async function myStudent(req: Parameters<typeof getMembership>[0]) {
  const m = getMembership(req);
  const student = m.studentId ? await Student.findOne({ _id: m.studentId, organizationId: m.organizationId }).select('name hostelId').lean() : null;
  if (!student?.hostelId) throw notFound('Your hostel');
  return { m, student, hostelId: student.hostelId };
}

/** The owner and the staff who work in the tenant's hostel. */
tenantComplaintsRouter.get('/recipients', async (req, res) => {
  const { m, hostelId } = await myStudent(req);
  const memberships = await Membership.find({
    organizationId: m.organizationId,
    status: 'active',
    $or: [{ role: 'owner' }, { role: { $in: STAFF_ROLES }, $or: [{ hostelAccess: 'all' }, { hostelIds: hostelId }] }],
  })
    .select('userId role')
    .lean();
  const [users, profiles] = await Promise.all([
    User.find({ _id: { $in: memberships.map((x) => x.userId) } }).select('name phone').lean(),
    StaffProfile.find({ membershipId: { $in: memberships.map((x) => x._id) } }).select('membershipId designation').lean(),
  ]);
  const name = new Map(users.map((u) => [idOf(u._id), u.name ?? 'Staff']));
  const designation = new Map(profiles.map((p) => [idOf(p.membershipId), p.designation]));
  const data: ComplaintPersonDTO[] = memberships
    .map((x) => ({ id: idOf(x._id), name: name.get(idOf(x.userId)) ?? '', title: designation.get(idOf(x._id)) || ROLE_LABELS[x.role as Role] }))
    // The owner first.
    .sort((a, b) => Number(b.title === ROLE_LABELS.owner) - Number(a.title === ROLE_LABELS.owner) || a.name.localeCompare(b.name));
  res.json({ data });
});

tenantComplaintsRouter.get('/', async (req, res) => {
  const { m } = await myStudent(req);
  const list = await Complaint.find({ organizationId: m.organizationId, studentId: m.studentId }).sort({ lastMessageAt: -1 }).limit(100).lean();
  res.json({ data: (await toDTOs(list as unknown as ComplaintLean[], getAuth(req).userId)).map(summary) });
});

tenantComplaintsRouter.post('/', async (req, res) => {
  const input = parse(createComplaintSchema, req.body);
  const { m, student, hostelId } = await myStudent(req);
  const assignee = await Membership.findOne({
    _id: input.assigneeId,
    organizationId: m.organizationId,
    status: 'active',
    $or: [{ role: 'owner' }, { role: { $in: STAFF_ROLES }, $or: [{ hostelAccess: 'all' }, { hostelIds: hostelId }] }],
  })
    .select('userId')
    .lean();
  if (!assignee) throw badRequest('Choose who to send it to', 'VALIDATION_ERROR');
  const now = new Date();
  const userId = getAuth(req).userId;
  const complaint = await Complaint.create({
    organizationId: m.organizationId,
    hostelId,
    studentId: student._id,
    studentUserId: userId,
    assigneeMembershipId: assignee._id,
    category: input.category,
    messages: [{ authorUserId: userId, from: 'tenant', text: input.text, at: now }],
    lastMessageAt: now,
  });
  await notify([assignee.userId], {
    title: `New complaint from ${student.name}`,
    body: `${COMPLAINT_CATEGORY_LABELS[input.category]}: ${short(input.text)}`,
    kind: 'complaint',
    data: { complaintId: idOf(complaint._id) },
    organizationId: m.organizationId,
  });
  const [dto] = await toDTOs([lean(complaint)], userId);
  res.status(201).json({ data: dto });
});

async function myComplaint(req: Parameters<typeof getMembership>[0]) {
  const m = getMembership(req);
  const complaint = await Complaint.findOne({ _id: idParam(req.params.complaintId, 'Complaint'), organizationId: m.organizationId, studentId: m.studentId });
  if (!complaint) throw notFound('Complaint');
  return complaint;
}

tenantComplaintsRouter.get('/:complaintId', async (req, res) => {
  const complaint = await myComplaint(req);
  const [dto] = await toDTOs([lean(complaint)], getAuth(req).userId);
  res.json({ data: dto });
});

/** A tenant's message; writing again on a resolved complaint opens it again. */
tenantComplaintsRouter.post('/:complaintId/messages', async (req, res) => {
  const { text } = parse(complaintMessageSchema, req.body);
  const complaint = await myComplaint(req);
  const userId = getAuth(req).userId;
  const now = new Date();
  complaint.messages.push({ authorUserId: userId, from: 'tenant', text, at: now });
  complaint.lastMessageAt = now;
  const reopened = complaint.status === 'resolved';
  complaint.status = 'open';
  complaint.resolvedAt = undefined;
  await complaint.save();
  const assignee = await Membership.findById(complaint.assigneeMembershipId).select('userId').lean();
  const student = await Student.findById(complaint.studentId).select('name').lean();
  if (assignee) {
    await notify([assignee.userId], {
      title: `${student?.name ?? 'Tenant'} ${reopened ? 'reopened a complaint' : 'replied'}`,
      body: short(text),
      kind: 'complaint',
      data: { complaintId: idOf(complaint._id) },
      organizationId: complaint.organizationId,
    });
  }
  const [dto] = await toDTOs([lean(complaint)], userId);
  res.json({ data: dto });
});

/* ------------------------------- owner and staff ------------------------------ */

export const staffComplaintsRouter = Router();

/** Complaints sent to this member, and with complaint.manage, all in hostels they look after. */
function visibleTo(m: MembershipContext) {
  const mine = { assigneeMembershipId: m.id };
  if (!m.permissions.has('complaint.manage')) return { organizationId: m.organizationId, ...mine };
  const hostels = m.hostelAccess === 'all' ? {} : { hostelId: { $in: m.hostelIds } };
  return { organizationId: m.organizationId, $or: [mine, hostels] };
}

staffComplaintsRouter.get('/', async (req, res) => {
  const m = getMembership(req);
  if (m.role === 'student' || m.role === 'guardian') throw notFound('Complaints');
  const { status } = parse(complaintListQuerySchema, req.query);
  const list = await Complaint.find({ ...visibleTo(m), ...(status ? { status } : {}) })
    .sort({ lastMessageAt: -1 })
    .limit(200)
    .lean();
  res.json({ data: (await toDTOs(list as unknown as ComplaintLean[], getAuth(req).userId)).map(summary) });
});

async function staffComplaint(req: Parameters<typeof getMembership>[0]) {
  const m = getMembership(req);
  const complaint = await Complaint.findOne({ _id: idParam(req.params.complaintId, 'Complaint'), ...visibleTo(m) });
  if (!complaint || (m.role === 'student' || m.role === 'guardian')) throw notFound('Complaint');
  if (idOf(complaint.assigneeMembershipId) !== m.id && !canAccessHostel(m, idOf(complaint.hostelId))) throw notFound('Complaint');
  return complaint;
}

staffComplaintsRouter.get('/:complaintId', async (req, res) => {
  const complaint = await staffComplaint(req);
  const [dto] = await toDTOs([lean(complaint)], getAuth(req).userId);
  res.json({ data: dto });
});

staffComplaintsRouter.post('/:complaintId/messages', async (req, res) => {
  const { text } = parse(complaintMessageSchema, req.body);
  const complaint = await staffComplaint(req);
  const userId = getAuth(req).userId;
  const now = new Date();
  complaint.messages.push({ authorUserId: userId, from: 'staff', text, at: now });
  complaint.lastMessageAt = now;
  await complaint.save();
  const me = await User.findById(userId).select('name').lean();
  await notify([complaint.studentUserId], {
    title: `Reply from ${me?.name ?? 'your hostel'}`,
    body: short(text),
    kind: 'complaint',
    data: { complaintId: idOf(complaint._id) },
    organizationId: complaint.organizationId,
  });
  const [dto] = await toDTOs([lean(complaint)], userId);
  res.json({ data: dto });
});

/** Mark resolved (or open again). The tenant is told. */
staffComplaintsRouter.post('/:complaintId/status', async (req, res) => {
  const { status } = parse(z.object({ status: z.enum(['open', 'resolved']) }), req.body);
  const complaint = await staffComplaint(req);
  complaint.status = status;
  complaint.resolvedAt = status === 'resolved' ? new Date() : undefined;
  await complaint.save();
  if (status === 'resolved') {
    await notify([complaint.studentUserId], {
      title: 'Complaint resolved',
      body: `Your ${COMPLAINT_CATEGORY_LABELS[complaint.category].toLowerCase()} complaint was marked resolved. Reply if it is not fixed.`,
      kind: 'complaint',
      data: { complaintId: idOf(complaint._id) },
      organizationId: complaint.organizationId,
    });
  }
  const [dto] = await toDTOs([lean(complaint)], getAuth(req).userId);
  res.json({ data: dto });
});

/* ------------------------------ notifications ------------------------------- */

export const notificationsRouter = Router();

notificationsRouter.get('/', async (req, res) => {
  res.json({ data: await listNotifications(getAuth(req).userId) });
});

/** Marks the given notifications (or all) as read. */
notificationsRouter.post('/read', async (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(z.string()).max(200).optional() }), req.body ?? {});
  await markNotificationsRead(getAuth(req).userId, ids);
  res.status(204).end();
});
