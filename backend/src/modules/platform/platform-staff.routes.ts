import type { PlatformStaffDTO } from '@atlease/shared';
import { Router } from 'express';
import { notFound } from '../../lib/errors';
import { idOf, idParam } from '../../lib/ids';
import { authenticate, requireSuperAdmin } from '../../middleware/auth';
import { Membership, Organization, User } from '../../models/identity';
import { StaffProfile } from '../../models/staff';

/**
 * Super admin: a business's staff. Mounted at /v1/platform/organizations/:orgId/staff.
 * Optional ?hostelId= keeps those who work in that hostel (including staff with access to all).
 */
export const platformStaffRouter = Router({ mergeParams: true });
platformStaffRouter.use(authenticate, requireSuperAdmin);

platformStaffRouter.get('/', async (req, res) => {
  const orgId = idParam((req.params as Record<string, string>).orgId, 'Organization');
  if (!(await Organization.exists({ _id: orgId }))) throw notFound('Organization');
  const hostelId = typeof req.query.hostelId === 'string' && req.query.hostelId ? idParam(req.query.hostelId, 'Hostel') : null;

  const memberships = await Membership.find({
    organizationId: orgId,
    role: { $nin: ['owner', 'student', 'guardian'] },
    status: { $ne: 'archived' },
    ...(hostelId ? { $or: [{ hostelAccess: 'all' }, { hostelIds: hostelId }] } : {}),
  })
    .sort({ createdAt: 1 })
    .lean();
  const [users, profiles] = await Promise.all([
    User.find({ _id: { $in: memberships.map((m) => m.userId) } }).select('name phone').lean(),
    StaffProfile.find({ membershipId: { $in: memberships.map((m) => m._id) } }).select('membershipId designation joiningDate').lean(),
  ]);
  const userById = new Map(users.map((u) => [idOf(u._id), u]));
  const profileByMembership = new Map(profiles.map((p) => [idOf(p.membershipId), p]));

  const data: PlatformStaffDTO[] = memberships.map((m) => {
    const user = userById.get(idOf(m.userId));
    const profile = profileByMembership.get(idOf(m._id));
    return {
      id: idOf(m._id),
      name: user?.name ?? null,
      phone: user?.phone ?? '',
      role: m.role,
      designation: profile?.designation ?? null,
      status: m.status,
      hostelAccess: m.hostelAccess,
      hostelIds: m.hostelIds.map((id) => idOf(id)),
      memberCodes: (m.memberCodes ?? []).map((c) => ({ hostelId: idOf(c.hostelId), code: c.code })),
      joiningDate: profile?.joiningDate ?? null,
      addedAt: m.createdAt.toISOString(),
    };
  });
  res.json({ data });
});
