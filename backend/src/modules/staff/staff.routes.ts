import {
  inviteStaffSchema,
  isGrantable,
  resolvePermissions,
  STAFF_ROLES,
  updateStaffSchema,
  type Permission,
  type StaffDTO,
} from '@atlease/shared';
import { Router } from 'express';
import type { Types } from 'mongoose';
import { audit } from '../../lib/audit';
import { getAuth, getMembership } from '../../lib/auth-context';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors';
import { idOf, idParam, isDuplicateKeyError } from '../../lib/ids';
import { parse } from '../../lib/validate';
import { requirePermission } from '../../middleware/auth';
import { Membership, User, type MembershipDoc } from '../../models/identity';
import { Hostel } from '../../models/property';

type StaffMembership = Pick<
  MembershipDoc,
  '_id' | 'role' | 'status' | 'hostelAccess' | 'hostelIds' | 'extraPermissions' | 'revokedPermissions' | 'createdAt'
>;

function toStaffDTO(
  m: StaffMembership,
  user: { _id: Types.ObjectId; name?: string | null | undefined; phone: string },
): StaffDTO {
  return {
    id: idOf(m._id),
    user: { id: idOf(user._id), name: user.name ?? null, phone: user.phone },
    role: m.role,
    status: m.status,
    hostelAccess: m.hostelAccess,
    hostelIds: m.hostelIds.map(idOf),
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
  const users = await User.find({ _id: { $in: memberships.map((x) => x.userId) } }).select('name phone').lean();
  const userById = new Map(users.map((u) => [idOf(u._id), u]));
  res.json({
    data: memberships.flatMap((x) => {
      const user = userById.get(idOf(x.userId));
      return user ? [toStaffDTO(x, user)] : [];
    }),
  });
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

  await audit(req, {
    action: 'staff.add',
    entityType: 'Membership',
    entityId: membership._id,
    meta: { role: input.role, phone: input.phone },
  });
  res.status(201).json({ data: toStaffDTO(membership, user) });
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
  await audit(req, { action: 'staff.update', entityType: 'Membership', entityId: membership._id, meta: { fields: Object.keys(input) } });
  res.json({ data: toStaffDTO(membership, user) });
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
