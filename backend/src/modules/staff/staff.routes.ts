import {
  DOCUMENT_CONTENT_TYPES,
  inviteStaffSchema,
  isGrantable,
  MAX_PHOTO_BYTES,
  resolvePermissions,
  STAFF_ROLES,
  staffDocumentKindQuerySchema,
  updateStaffProfileSchema,
  updateStaffSchema,
  type Permission,
  type StaffDTO,
  type StaffProfileDTO,
  type StaffSalaryDTO,
} from '@atlease/shared';
import express, { Router } from 'express';
import type { Types } from 'mongoose';
import { audit } from '../../lib/audit';
import { getAuth, getMembership } from '../../lib/auth-context';
import { AppError, badRequest, conflict, forbidden, notFound } from '../../lib/errors';
import { sniffDocumentType, storage, storageKey } from '../../lib/storage';
import { idOf, idParam, isDuplicateKeyError } from '../../lib/ids';
import { parse } from '../../lib/validate';
import { requirePermission } from '../../middleware/auth';
import { Membership, User, type MembershipDoc } from '../../models/identity';
import { Hostel } from '../../models/property';
import { StaffProfile } from '../../models/staff';
import { syncStaffMemberCodes } from '../members/member-codes';
import { currentMonth, profilesFor, salariesFor, toStaffProfileDTO } from './staff.service';

type StaffMembership = Pick<
  MembershipDoc,
  '_id' | 'userId' | 'role' | 'status' | 'hostelAccess' | 'hostelIds' | 'memberCodes' | 'extraPermissions' | 'revokedPermissions' | 'createdAt'
>;

function toStaffDTO(
  m: StaffMembership,
  user: { _id: Types.ObjectId; name?: string | null | undefined; phone: string },
  profile: StaffProfileDTO | null = null,
  salary?: StaffSalaryDTO,
): StaffDTO {
  return {
    profile,
    salary: salary ?? { month: currentMonth(), salary: profile?.monthlySalary ?? 0, advances: 0, paid: 0, due: profile?.monthlySalary ?? 0 },
    id: idOf(m._id),
    user: { id: idOf(user._id), name: user.name ?? null, phone: user.phone },
    role: m.role,
    status: m.status,
    hostelAccess: m.hostelAccess,
    hostelIds: m.hostelIds.map(idOf),
    memberCodes: (m.memberCodes ?? []).map((c) => ({ hostelId: idOf(c.hostelId), code: c.code })),
    extraPermissions: m.extraPermissions as Permission[],
    revokedPermissions: m.revokedPermissions as Permission[],
    permissions: resolvePermissions(m.role, m.extraPermissions, m.revokedPermissions),
    createdAt: m.createdAt.toISOString(),
  };
}

async function assertHostelsInOrg(organizationId: string, hostelIds: string[]): Promise<void> {
  if (hostelIds.length === 0) return;
  const found = await Hostel.countDocuments({ _id: { $in: hostelIds }, organizationId });
  if (found !== new Set(hostelIds).size) throw badRequest('One or more hostels were not found', 'HOSTEL_NOT_FOUND');
}

function assertGrantable(permissions: readonly Permission[] | undefined): void {
  const blocked = (permissions ?? []).filter((p) => !isGrantable(p));
  if (blocked.length > 0) {
    throw badRequest(`Only the owner can have: ${blocked.join(', ')}`, 'PERMISSION_NOT_GRANTABLE');
  }
}

/** Staff DTOs with profiles and this month's salary. */
async function staffDTOs(organizationId: string, memberships: StaffMembership[] & Array<{ userId: Types.ObjectId }>, month?: string) {
  const users = await User.find({ _id: { $in: memberships.map((x) => x.userId) } }).select('name phone').lean();
  const userById = new Map(users.map((u) => [idOf(u._id), u]));
  const profiles = await profilesFor(organizationId, memberships.map((x) => x._id));
  const salaries = await salariesFor(
    organizationId,
    memberships.map((x) => ({ id: idOf(x._id), monthlySalary: profiles.get(idOf(x._id))?.monthlySalary ?? 0 })),
    month,
  );
  return memberships.flatMap((x) => {
    const user = userById.get(idOf(x.userId));
    const profile = profiles.get(idOf(x._id));
    return user ? [toStaffDTO(x, user, profile ? toStaffProfileDTO(profile) : null, salaries.get(idOf(x._id)))] : [];
  });
}

/** Mounted at /v1/staff behind authenticate + requireMembership. */
export const staffRouter = Router();

staffRouter.get('/', requirePermission('staff.read'), async (req, res) => {
  const m = getMembership(req);
  const memberships = await Membership.find({
    organizationId: m.organizationId,
    role: { $in: ['owner', ...STAFF_ROLES] },
    status: { $ne: 'archived' },
  })
    .sort({ createdAt: 1 })
    .lean();
  res.json({ data: await staffDTOs(m.organizationId, memberships) });
});

/** Adds a staff member by phone number. They log in with OTP on that number. */
staffRouter.post('/', requirePermission('staff.manage'), async (req, res) => {
  const input = parse(inviteStaffSchema, req.body);
  const m = getMembership(req);
  assertGrantable(input.extraPermissions);
  const hostelIds = input.hostelAccess === 'all' ? [] : input.hostelIds;
  await assertHostelsInOrg(m.organizationId, hostelIds);

  let user = await User.findOne({ phone: input.phone });
  if (!user) {
    try {
      user = await User.create({ phone: input.phone, name: input.name });
    } catch (err) {
      if (!isDuplicateKeyError(err)) throw err;
      user = await User.findOne({ phone: input.phone });
      if (!user) throw err;
    }
  } else if (!user.name) {
    user.name = input.name;
    await user.save();
  }

  const settings = {
    status: 'active' as const,
    hostelAccess: input.hostelAccess,
    hostelIds,
    extraPermissions: input.extraPermissions,
    revokedPermissions: input.revokedPermissions,
  };
  const existing = await Membership.findOne({ organizationId: m.organizationId, userId: user._id, role: input.role });
  if (existing && existing.status !== 'archived') {
    throw conflict(`This person is already a ${input.role.replace('_', ' ')} here`, 'STAFF_EXISTS');
  }
  const membership = existing
    ? await existing.set(settings).save()
    : await Membership.create({
        ...settings,
        organizationId: m.organizationId,
        userId: user._id,
        role: input.role,
        invitedBy: getAuth(req).userId,
      });

  if (input.profile) {
    await StaffProfile.updateOne(
      { membershipId: membership._id },
      { $set: { ...input.profile, organizationId: m.organizationId, userId: user._id } },
      { upsert: true },
    );
  }
  await syncStaffMemberCodes(m.organizationId);
  await audit(req, {
    action: 'staff.add',
    entityType: 'Membership',
    entityId: membership._id,
    meta: { role: input.role, phone: input.phone },
  });
  const fresh = (await Membership.findById(membership._id).lean()) ?? membership.toObject();
  const [dto] = await staffDTOs(m.organizationId, [fresh]);
  res.status(201).json({ data: dto });
});

async function findStaffMembership(organizationId: string, membershipId: string) {
  const membership = await Membership.findOne({
    _id: membershipId,
    organizationId,
    role: { $in: STAFF_ROLES },
    status: { $ne: 'archived' },
  });
  if (!membership) throw notFound('Staff member');
  return membership;
}

staffRouter.patch('/:membershipId', requirePermission('staff.manage'), async (req, res) => {
  const input = parse(updateStaffSchema, req.body);
  const m = getMembership(req);
  const membership = await findStaffMembership(m.organizationId, idParam(req.params.membershipId, 'Staff member'));
  if (idOf(membership.userId) === getAuth(req).userId) throw forbidden('You cannot change your own access');
  assertGrantable(input.extraPermissions);
  if (input.hostelIds) await assertHostelsInOrg(m.organizationId, input.hostelIds);

  membership.set(input);
  if (membership.hostelAccess === 'all') membership.hostelIds = [];
  if (membership.hostelAccess === 'selected' && membership.hostelIds.length === 0) {
    throw badRequest('Select at least one hostel', 'VALIDATION_ERROR');
  }
  try {
    await membership.save();
  } catch (err) {
    if (isDuplicateKeyError(err)) throw conflict('This person already has that role here', 'STAFF_EXISTS');
    throw err;
  }

  const user = await User.findById(membership.userId).select('name phone').lean();
  if (!user) throw notFound('User');
  // A hostel newly given to them brings an ID there.
  await syncStaffMemberCodes(m.organizationId);
  await audit(req, { action: 'staff.update', entityType: 'Membership', entityId: membership._id, meta: { fields: Object.keys(input) } });
  const updated = (await Membership.findById(membership._id).lean()) ?? membership.toObject();
  const [dto] = await staffDTOs(m.organizationId, [updated]);
  res.json({ data: dto ?? toStaffDTO(membership, user) });
});

/** Removes access at once. The record is archived so past actions stay attributable. */
staffRouter.delete('/:membershipId', requirePermission('staff.manage'), async (req, res) => {
  const m = getMembership(req);
  const membership = await findStaffMembership(m.organizationId, idParam(req.params.membershipId, 'Staff member'));
  if (idOf(membership.userId) === getAuth(req).userId) throw forbidden('You cannot remove yourself');
  membership.status = 'archived';
  await membership.save();
  await audit(req, { action: 'staff.remove', entityType: 'Membership', entityId: membership._id });
  res.status(204).end();
});

/** One staff member with profile and the salary of a month (`?month=YYYY-MM`, default this month). */
staffRouter.get('/:membershipId', requirePermission('staff.read'), async (req, res) => {
  const m = getMembership(req);
  const membership = await findStaffMembership(m.organizationId, idParam(req.params.membershipId, 'Staff member'));
  const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : undefined;
  const [dto] = await staffDTOs(m.organizationId, [membership.toObject()], month);
  if (!dto) throw notFound('Staff member');
  res.json({ data: dto });
});

/** Personal details and salary. */
staffRouter.patch('/:membershipId/profile', requirePermission('staff.manage'), async (req, res) => {
  const { name, ...input } = parse(updateStaffProfileSchema, req.body);
  const m = getMembership(req);
  const membership = await findStaffMembership(m.organizationId, idParam(req.params.membershipId, 'Staff member'));
  if (name) await User.updateOne({ _id: membership.userId }, { $set: { name } });
  await StaffProfile.updateOne(
    { membershipId: membership._id },
    { $set: { ...input, organizationId: m.organizationId, userId: membership.userId } },
    { upsert: true },
  );
  await audit(req, {
    action: 'staff.profile.update',
    entityType: 'Membership',
    entityId: membership._id,
    meta: { fields: [...Object.keys(input), ...(name ? ['name'] : [])] },
  });
  const [dto] = await staffDTOs(m.organizationId, [membership.toObject()]);
  res.json({ data: dto });
});

/** A staff member's photo or Aadhaar (raw body, photo or PDF up to 5 MB) with `?kind=staff_photo|staff_id_proof`. */
staffRouter.post(
  '/:membershipId/documents',
  requirePermission('staff.manage'),
  express.raw({ type: [...DOCUMENT_CONTENT_TYPES], limit: MAX_PHOTO_BYTES }),
  async (req, res) => {
    const m = getMembership(req);
    const membership = await findStaffMembership(m.organizationId, idParam(req.params.membershipId, 'Staff member'));
    const { kind } = parse(staffDocumentKindQuerySchema, req.query);
    if (!storage.isConfigured()) throw new AppError(503, 'STORAGE_NOT_CONFIGURED', 'File upload is not set up on this server yet.');
    const body: unknown = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0) throw badRequest('Send a photo or a PDF of up to 5 MB', 'INVALID_FILE');
    const contentType = sniffDocumentType(body);
    if (!contentType) throw badRequest('This file is not a photo (JPEG, PNG, WebP) or a PDF', 'INVALID_FILE');
    const ext = contentType === 'application/pdf' ? 'pdf' : contentType === 'image/jpeg' ? 'jpg' : contentType.slice('image/'.length);
    const key = storageKey(`staff/${m.organizationId}/${idOf(membership._id)}/${kind}-${Date.now().toString(36)}.${ext}`);
    await storage.put(key, body, contentType);

    const before = await StaffProfile.findOne({ membershipId: membership._id }).select('documents').lean();
    await StaffProfile.updateOne(
      { membershipId: membership._id },
      { $setOnInsert: { organizationId: m.organizationId, userId: membership.userId }, $pull: { documents: { kind } } },
      { upsert: true },
    );
    await StaffProfile.updateOne({ membershipId: membership._id }, { $push: { documents: { kind, key, contentType, size: body.length } } });
    for (const old of before?.documents?.filter((d) => d.kind === kind) ?? []) await storage.delete(old.key);
    await audit(req, { action: 'staff.document.add', entityType: 'Membership', entityId: membership._id, meta: { kind } });
    const [dto] = await staffDTOs(m.organizationId, [membership.toObject()]);
    res.status(201).json({ data: dto });
  },
);

staffRouter.get('/:membershipId/documents/:documentId', requirePermission('staff.read'), async (req, res) => {
  const m = getMembership(req);
  const membershipId = idParam(req.params.membershipId, 'Staff member');
  const documentId = idParam(req.params.documentId, 'Document');
  const profile = await StaffProfile.findOne({ membershipId, organizationId: m.organizationId }).select('documents').lean();
  const doc = profile?.documents?.find((d) => idOf(d._id) === documentId);
  if (!doc) throw notFound('Document');
  const object = await storage.get(doc.key);
  res.setHeader('Content-Type', doc.contentType);
  if (object.size !== undefined) res.setHeader('Content-Length', String(object.size));
  res.setHeader('Cache-Control', 'private, max-age=86400');
  object.body.on('error', () => res.destroy());
  object.body.pipe(res);
});
