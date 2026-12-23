import {
  gatewayConfigSchema,
  ORG_STATUSES,
  platformOrgQuerySchema,
  platformUpdateOrgSchema,
  type OrgStatus,
  type PlatformOrgDetailDTO,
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
import { Bed, Hostel } from '../../models/property';
import { Student } from '../../models/residents';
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

/**
 * Detail for the platform team. Deliberately leaves out money and student personal data:
 * super admins see usage, not a hostel's private records.
 */
async function getOrgDetail(orgId: string): Promise<PlatformOrgDetailDTO> {
  const org = await Organization.findById(orgId).lean();
  if (!org) throw notFound('Organization');
  const [[item], hostels, staffCount] = await Promise.all([
    toListItems([org]),
    Hostel.find({ organizationId: org._id }).sort({ createdAt: 1 }).lean(),
    Membership.countDocuments({ organizationId: org._id, role: { $nin: ['owner', 'student', 'guardian'] }, status: 'active' }),
  ]);
  if (!item) throw notFound('Organization');

  const bedRows = await Bed.aggregate<{ _id: Types.ObjectId; beds: number; occupied: number }>([
    { $match: { hostelId: { $in: hostels.map((h) => h._id) }, deletedAt: null } },
    {
      $group: {
        _id: '$hostelId',
        beds: { $sum: 1 },
        occupied: { $sum: { $cond: [{ $in: ['$status', ['occupied', 'notice']] }, 1, 0] } },
      },
    },
  ]);
  const bedsByHostel = new Map(bedRows.map((r) => [idOf(r._id), r]));

  return {
    ...item,
    email: org.email ?? null,
    city: org.city ?? null,
    notes: org.notes ?? null,
    staffCount,
    hostels: hostels.map((h) => ({
      id: idOf(h._id),
      name: h.name,
      code: h.code,
      city: h.address?.city ?? '',
      category: h.category,
      status: h.status,
      beds: bedsByHostel.get(idOf(h._id))?.beds ?? 0,
      occupied: bedsByHostel.get(idOf(h._id))?.occupied ?? 0,
    })),
  };
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Mounted at /v1/platform. Super admin panel only. */
export const platformRouter = Router();
platformRouter.use(authenticate, requireSuperAdmin);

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
