import {
  gatewayConfigSchema,
  ORG_STATUSES,
  RESIDENT_STUDENT_STATUSES,
  studentListQuerySchema,
  platformOrgQuerySchema,
  platformUpdateOrgSchema,
  type OrgStatus,
  type PlatformOrgDetailDTO,
  type PlatformTenantDTO,
  type PlatformOrgListItemDTO,
  type PlatformStatsDTO,
  type StudentStatus,
} from '@atlease/shared';
import { Router } from 'express';
import type { Types } from 'mongoose';
import { audit } from '../../lib/audit';
import { notFound } from '../../lib/errors';
import { idOf, idParam } from '../../lib/ids';
import { getAuth } from '../../lib/auth-context';
import { parse } from '../../lib/validate';
import { authenticate, requireSuperAdmin } from '../../middleware/auth';
import { Membership, Organization, User } from '../../models/identity';
import { storage } from '../../lib/storage';
import { Payment } from '../../models/finance';
import { Bed, Hostel, Room } from '../../models/property';
import { BedAllocation, Stay, Student } from '../../models/residents';
import { dataDeletedBy, restoreOwner } from '../auth/delete-account';
import { buildListContext } from '../students/students.service';
import { toStudentDetailDTO } from '../students/students.dto';
import { getGatewayConfig, removeGatewayConfig, saveGatewayConfig } from '../gateway/gateway.service';

const LIVING_STATUSES: StudentStatus[] = ['active', 'on_leave', 'notice'];

async function countBy(
  model: typeof Hostel | typeof Bed | typeof Student,
  match: Record<string, unknown>,
  orgIds: Types.ObjectId[],
): Promise<Map<string, number>> {
  const rows = await (model as typeof Hostel).aggregate<{ _id: Types.ObjectId; count: number }>([
    { $match: { ...match, organizationId: { $in: orgIds } } },
    { $group: { _id: '$organizationId', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [idOf(r._id), r.count]));
}

type OrgLean = {
  _id: Types.ObjectId;
  name: string;
  status: OrgStatus;
  plan: string;
  trialEndsAt?: Date | null | undefined;
  createdAt: Date;
  ownerUserId: Types.ObjectId;
};

async function toListItems(orgs: OrgLean[]): Promise<PlatformOrgListItemDTO[]> {
  const ids = orgs.map((o) => o._id);
  const [owners, hostelDocs, beds, students] = await Promise.all([
    User.find({ _id: { $in: orgs.map((o) => o.ownerUserId) } }).select('name phone').lean(),
    Hostel.find({ organizationId: { $in: ids }, status: 'active' }).select('organizationId name').sort({ createdAt: 1 }).lean(),
    countBy(Bed, { deletedAt: null }, ids),
    countBy(Student, { status: { $in: LIVING_STATUSES } }, ids),
  ]);
  const ownerById = new Map(owners.map((u) => [idOf(u._id), u]));
  const hostelNames = new Map<string, string[]>();
  for (const h of hostelDocs) {
    const key = idOf(h.organizationId);
    hostelNames.set(key, [...(hostelNames.get(key) ?? []), h.name]);
  }
  return orgs.map((o) => {
    const owner = ownerById.get(idOf(o.ownerUserId));
    const id = idOf(o._id);
    return {
      id,
      name: o.name,
      status: o.status,
      plan: o.plan,
      trialEndsAt: o.trialEndsAt?.toISOString() ?? null,
      createdAt: o.createdAt.toISOString(),
      owner: owner ? { id: idOf(owner._id), name: owner.name ?? null, phone: owner.phone } : null,
      hostelCount: hostelNames.get(id)?.length ?? 0,
      hostelNames: hostelNames.get(id) ?? [],
      bedCount: beds.get(id) ?? 0,
      activeStudents: students.get(id) ?? 0,
    };
  });
}

/** Full occupancy estimates use listed rents only, excluding actual payments and resident data. */
async function getOrgDetail(orgId: string): Promise<PlatformOrgDetailDTO> {
  const org = await Organization.findById(orgId).lean();
  if (!org) throw notFound('Organization');
  const [[item], hostels, staffCount] = await Promise.all([
    toListItems([org]),
    Hostel.find({ organizationId: org._id }).sort({ createdAt: 1 }).lean(),
    Membership.countDocuments({ organizationId: org._id, role: { $nin: ['owner', 'student', 'guardian'] }, status: 'active' }),
  ]);
  if (!item) throw notFound('Organization');

  const units = hostels.map((h) => h._id);
  const filter = { organizationId: org._id, hostelId: { $in: units } };
  const [rooms, beds] = await Promise.all([
    Room.find(filter).select('hostelId monthlyRent').lean(),
    Bed.find({ ...filter, deletedAt: null }).select('hostelId roomId rentOverride status').lean(),
  ]);
  const totals = new Map(hostels.map((h) => [idOf(h), { rooms: 0, beds: 0, occupied: 0, maxMonthlyRentPaise: 0 }]));
  const rents = new Map<string, number>();
  for (const room of rooms) {
    const key = idOf(room.hostelId);
    totals.get(key)!.rooms++;
    rents.set(key + ':' + idOf(room), room.monthlyRent);
  }
  for (const bed of beds) {
    const key = idOf(bed.hostelId);
    const unit = totals.get(key)!;
    unit.beds++;
    if (bed.status === 'occupied' || bed.status === 'notice') unit.occupied++;
    unit.maxMonthlyRentPaise += bed.rentOverride ?? rents.get(key + ':' + idOf(bed.roomId)) ?? 0;
  }

  return {
    ...item,
    email: org.email ?? null,
    city: org.city ?? null,
    notes: org.notes ?? null,
    dataDeleteBy: org.deletionRequestedAt ? dataDeletedBy(org.deletionRequestedAt) : null,
    staffCount,
    hostels: hostels.map((h) => ({
      id: idOf(h._id),
      name: h.name,
      code: h.code,
      city: h.address?.city ?? '',
      category: h.category,
      status: h.status,
      ...totals.get(idOf(h))!,
      createdAt: h.createdAt.toISOString(),
      address: [h.address?.line1, h.address?.line2, h.address?.city, h.address?.district, h.address?.state, h.address?.pincode].filter(Boolean).join(', '),
      contacts: h.contactPhones?.length ? h.contactPhones : h.contactPhone ? [h.contactPhone] : [],
      photos: (h.photos ?? []).map((p) => ({ id: idOf(p._id), category: p.category ?? 'exterior' })),
    })),
  };
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Mounted at /v1/platform. Super admin panel only. */
export const platformRouter = Router();
platformRouter.use(authenticate, requireSuperAdmin);

platformRouter.get('/organizations/:orgId/hostels/:hostelId/photos/:photoId', async (req, res) => {
  const photoId = idParam(req.params.photoId, 'Photo');
  const hostel = await Hostel.findOne({
    _id: idParam(req.params.hostelId, 'Hostel'),
    organizationId: idParam(req.params.orgId, 'Organization'),
  }).select('photos').lean();
  const photo = hostel?.photos?.find((p) => idOf(p._id) === photoId);
  if (!photo) throw notFound('Photo');
  const object = await storage.get(photo.key);
  res.setHeader('Content-Type', photo.contentType);
  res.setHeader('Cache-Control', 'private, no-store');
  object.body.on('error', () => res.destroy());
  object.body.pipe(res);
});

platformRouter.get('/organizations/:orgId/tenants', async (req, res) => {
  const organizationId = idParam(req.params.orgId, 'Organization');
  const { hostelId, page, limit, q } = parse(studentListQuerySchema, req.query);
  const digits = q?.replace(/\D/g, '') ?? '';
  const filter = {
    organizationId,
    status: { $in: [...RESIDENT_STUDENT_STATUSES] },
    ...(hostelId && { hostelId }),
    ...(q && { $or: [
      { name: new RegExp(escapeRegex(q), 'i') },
      { memberCode: q.toUpperCase() },
      ...(digits.length >= 3 ? [{ phone: new RegExp(digits) }] : []),
    ] }),
  };
  // Earlier stays and voided receipts must not activate a new admission.
  const paidStays = await Payment.distinct('stayId', {
    organizationId, ...(hostelId && { hostelId }), status: 'success', stayId: { $ne: null },
  });
  const paidIds = new Set(paidStays.map((id) => String(id)));
  const active = { ...filter, currentStayId: { $in: paidStays } };
  const deactive = { ...filter, currentStayId: { $nin: paidStays } };
  const section = req.query.section;
  const selected = section === 'active' ? active : section === 'deactive' ? deactive : filter;
  const [activeCount, deactiveCount, students] = await Promise.all([
    Student.countDocuments(active),
    Student.countDocuments(deactive),
    Student.find(selected).select('name phone memberCode status hostelId currentBedId currentStayId institution')
      .sort({ name: 1, _id: 1 }).skip((page - 1) * limit).limit(limit).lean(),
  ]);
  const [beds, stays] = await Promise.all([
    Bed.find({ organizationId, _id: { $in: students.map((s) => s.currentBedId) } }).select('roomId hostelId code').lean(),
    Stay.find({ organizationId, _id: { $in: students.map((s) => s.currentStayId) } }).select('admissionDate').lean(),
  ]);
  const rooms = await Room.find({ organizationId, _id: { $in: beds.map((b) => b.roomId) } }).select('number').lean();
  const bedById = new Map(beds.map((b) => [idOf(b), b]));
  const roomById = new Map(rooms.map((r) => [idOf(r), r.number]));
  const admissionById = new Map(stays.map((s) => [idOf(s), s.admissionDate]));
  const data = students.map((s): PlatformTenantDTO => {
    const bed = s.currentBedId ? bedById.get(idOf(s.currentBedId)) : undefined;
    return {
      paymentActive: !!s.currentStayId && paidIds.has(idOf(s.currentStayId)),
      id: idOf(s), name: s.name, phone: s.phone, memberCode: s.memberCode ?? null, status: s.status,
      admissionDate: s.currentStayId ? admissionById.get(idOf(s.currentStayId)) ?? null : null,
      roomNumber: bed ? roomById.get(idOf(bed.roomId)) ?? null : null,
      bedNumber: bed?.code ?? null,
      institutionType: s.institution?.type ?? null,
      institutionName: s.institution?.name ?? null,
      institutionPhone: s.institution?.contactPhone ?? null,
      course: s.institution?.course ?? null,
      year: s.institution?.year ?? null,
    };
  });
  res.setHeader('Cache-Control', 'private, no-store');
  const total = section === 'active' ? activeCount : section === 'deactive' ? deactiveCount : activeCount + deactiveCount;
  res.json({ data, meta: { page, limit, total }, counts: { active: activeCount, deactive: deactiveCount } });
});

platformRouter.get('/organizations/:orgId/tenants/:tenantId', async (req, res) => {
  const organizationId = idParam(req.params.orgId, 'Organization');
  const studentId = idParam(req.params.tenantId, 'Tenant');
  const student = await Student.findOne({
    _id: studentId, organizationId, status: { $in: [...RESIDENT_STUDENT_STATUSES] },
  }).lean();
  if (!student) throw notFound('Tenant');
  const [ctx, stays, allocations] = await Promise.all([
    buildListContext(organizationId, [student]),
    Stay.find({ organizationId, studentId }).sort({ admissionDate: -1 }).lean(),
    BedAllocation.find({ organizationId, studentId }).sort({ from: -1 }).lean(),
  ]);
  const data = toStudentDetailDTO(student, ctx, stays, allocations);
  data.photoPath = data.photoPath ? '/v1/platform/organizations/' + organizationId + '/tenants/' + studentId + '/photo' : null;
  await audit(req, { action: 'platform.tenant.view', entityType: 'Student', entityId: studentId, organizationId });
  res.setHeader('Cache-Control', 'private, no-store');
  res.json({ data });
});

platformRouter.get('/organizations/:orgId/tenants/:tenantId/photo', async (req, res) => {
  const student = await Student.findOne({
    _id: idParam(req.params.tenantId, 'Tenant'),
    organizationId: idParam(req.params.orgId, 'Organization'),
    status: { $in: [...RESIDENT_STUDENT_STATUSES] },
  }).select('documents').lean();
  const photo = [...(student?.documents ?? [])].reverse()
    .find((d) => d.kind === 'student_photo' && d.contentType.startsWith('image/'));
  if (!photo) throw notFound('Photo');
  const object = await storage.get(photo.key);
  res.setHeader('Content-Type', photo.contentType);
  res.setHeader('Cache-Control', 'private, no-store');
  object.body.on('error', () => res.destroy());
  object.body.pipe(res);
});

platformRouter.get('/stats', async (_req, res) => {
  const [orgRows, hostels, beds, activeStudents, users] = await Promise.all([
    Organization.aggregate<{ _id: OrgStatus; count: number }>([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Hostel.countDocuments({ status: 'active' }),
    Bed.countDocuments({ deletedAt: null }),
    Student.countDocuments({ status: { $in: LIVING_STATUSES } }),
    User.countDocuments(),
  ]);
  const organizations = Object.fromEntries(ORG_STATUSES.map((s) => [s, 0])) as Record<OrgStatus, number>;
  for (const row of orgRows) organizations[row._id] = row.count;
  const stats: PlatformStatsDTO = {
    organizations: { ...organizations, total: orgRows.reduce((sum, r) => sum + r.count, 0) },
    hostels,
    beds,
    activeStudents,
    users,
  };
  res.json({ data: stats });
});

platformRouter.get('/organizations', async (req, res) => {
  const query = parse(platformOrgQuerySchema, req.query);
  const filter: Record<string, unknown> = {};
  if (query.status) filter.status = query.status;
  if (query.q) {
    // Search by business name, or by the name or code of any of its hostels.
    const pattern = new RegExp(escapeRegex(query.q), 'i');
    const byHostel = await Hostel.distinct('organizationId', { $or: [{ name: pattern }, { code: pattern }] });
    filter.$or = [{ name: pattern }, { _id: { $in: byHostel } }];
  }
  const [total, orgs] = await Promise.all([
    Organization.countDocuments(filter),
    Organization.find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
  ]);
  res.json({ data: await toListItems(orgs), meta: { page: query.page, limit: query.limit, total } });
});

platformRouter.get('/organizations/:orgId', async (req, res) => {
  res.json({ data: await getOrgDetail(idParam(req.params.orgId, 'Organization')) });
});

/** Suspend / reactivate an account, extend a trial, change the plan or keep notes. */
platformRouter.patch('/organizations/:orgId', async (req, res) => {
  const input = parse(platformUpdateOrgSchema, req.body);
  const orgId = idParam(req.params.orgId, 'Organization');
  const update: Record<string, unknown> = { ...input };
  if (input.trialEndsAt) update.trialEndsAt = new Date(`${input.trialEndsAt}T23:59:59+05:30`);
  const org = await Organization.findByIdAndUpdate(orgId, { $set: update }, { returnDocument: 'after' }).lean();
  if (!org) throw notFound('Organization');
  // Opened again after the owner deleted it: the owner can log in again too.
  if (org.deletionRequestedAt && (input.status === 'active' || input.status === 'trial')) await restoreOwner(org);
  await audit(req, {
    action: 'platform.organization.update',
    entityType: 'Organization',
    entityId: org._id,
    organizationId: org._id,
    meta: { ...input },
  });
  res.json({ data: await getOrgDetail(orgId) });
});

/* ------------- online payments: the super admin adds each business's Cashfree keys ------------- */

async function orgIdOrThrow(raw: string | string[] | undefined): Promise<string> {
  const orgId = idParam(raw, 'Organization');
  if (!(await Organization.exists({ _id: orgId }))) throw notFound('Organization');
  return orgId;
}

platformRouter.get('/organizations/:orgId/payment-gateway', async (req, res) => {
  res.json({ data: await getGatewayConfig(await orgIdOrThrow(req.params.orgId)) });
});

/** Checks the keys with Cashfree, then stores them (the secret encrypted, only its last 4 shown). */
platformRouter.put('/organizations/:orgId/payment-gateway', async (req, res) => {
  const orgId = await orgIdOrThrow(req.params.orgId);
  const input = parse(gatewayConfigSchema, req.body);
  const config = await saveGatewayConfig(orgId, getAuth(req).userId, input);
  await audit(req, {
    action: 'payment_gateway.save',
    entityType: 'Organization',
    entityId: orgId,
    organizationId: orgId,
    meta: { environment: input.environment, appId: input.appId, by: 'super_admin' },
  });
  res.json({ data: config });
});

platformRouter.delete('/organizations/:orgId/payment-gateway', async (req, res) => {
  const orgId = await orgIdOrThrow(req.params.orgId);
  await removeGatewayConfig(orgId);
  await audit(req, { action: 'payment_gateway.remove', entityType: 'Organization', entityId: orgId, organizationId: orgId, meta: { by: 'super_admin' } });
  res.status(204).end();
});
