import { resolvePermissions, type HostelAccess, type OrgStatus, type Permission, type Role } from '@atlease/shared';
import type { Request } from 'express';
import { isValidObjectId } from 'mongoose';
import { Membership, Organization } from '../models/identity';
import { forbidden, unauthorized } from './errors';

/** The organization + role the request acts as. */
export interface MembershipContext {
  id: string;
  organizationId: string;
  orgStatus: OrgStatus;
  role: Role;
  hostelAccess: HostelAccess;
  hostelIds: string[];
  permissions: ReadonlySet<Permission>;
  studentId: string | null;
}

export interface AuthContext {
  userId: string;
  sessionId: string;
  phone: string;
  isSuperAdmin: boolean;
  membership: MembershipContext | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export function getAuth(req: Request): AuthContext {
  if (!req.auth) throw unauthorized();
  return req.auth;
}

export function getMembership(req: Request): MembershipContext {
  const { membership } = getAuth(req);
  if (!membership) throw forbidden('Choose a hostel business to continue', 'NO_MEMBERSHIP');
  return membership;
}

export function canAccessHostel(m: MembershipContext, hostelId: string): boolean {
  return m.hostelAccess === 'all' || m.hostelIds.includes(hostelId);
}

/** Mongo filter for documents that carry `organizationId` + `hostelId`, limited to hostels the member may see. */
export function hostelScopeFilter(m: MembershipContext): Record<string, unknown> {
  return m.hostelAccess === 'all'
    ? { organizationId: m.organizationId }
    : { organizationId: m.organizationId, hostelId: { $in: m.hostelIds } };
}

export async function loadMembershipContext(membershipId: string, userId: string): Promise<MembershipContext | null> {
  if (!isValidObjectId(membershipId)) return null;
  const membership = await Membership.findOne({ _id: membershipId, userId, status: 'active' }).lean();
  if (!membership) return null;
  const org = await Organization.findById(membership.organizationId).select('status').lean();
  if (!org) return null;
  return {
    id: String(membership._id),
    organizationId: String(membership.organizationId),
    orgStatus: org.status,
    role: membership.role,
    hostelAccess: membership.hostelAccess,
    hostelIds: membership.hostelIds.map(String),
    permissions: new Set(
      resolvePermissions(membership.role, membership.extraPermissions, membership.revokedPermissions),
    ),
    studentId: membership.studentId ? String(membership.studentId) : null,
  };
}
