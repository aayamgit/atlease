import type { Permission, Role } from '@atlease/shared';
import type { RequestHandler } from 'express';
import { env } from '../config/env';
import { getAuth, getMembership, loadMembershipContext } from '../lib/auth-context';
import { forbidden, unauthorized } from '../lib/errors';
import { verifyAccessToken } from '../lib/jwt';
import { Session, User } from '../models/identity';

/** Verifies the bearer token and loads who is calling. Revoked sessions are refused at once. */
export const authenticate: RequestHandler = async (req, _res, next) => {
  const header = req.get('authorization');
  if (!header?.startsWith('Bearer ')) throw unauthorized('Missing access token', 'TOKEN_MISSING');
  const claims = await verifyAccessToken(header.slice('Bearer '.length).trim());

  const [session, user] = await Promise.all([
    Session.findById(claims.sid).select('userId revokedAt expiresAt').lean(),
    User.findById(claims.sub).select('phone status').lean(),
  ]);
  if (!session || session.revokedAt || session.expiresAt <= new Date() || String(session.userId) !== claims.sub) {
    throw unauthorized('Your session has ended. Please log in again.', 'SESSION_REVOKED');
  }
  if (!user || user.status !== 'active') throw unauthorized('This account is disabled', 'ACCOUNT_DISABLED');

  req.auth = {
    userId: claims.sub,
    sessionId: claims.sid,
    phone: user.phone,
    isSuperAdmin: env.SUPER_ADMIN_PHONES.includes(user.phone),
    membership: claims.mid ? await loadMembershipContext(claims.mid, claims.sub) : null,
  };
  next();
};

/** Needs an active membership in an organization that is not suspended. */
export const requireMembership: RequestHandler = (req, _res, next) => {
  const membership = getMembership(req);
  if (membership.orgStatus === 'suspended' || membership.orgStatus === 'cancelled') {
    throw forbidden('This hostel account is suspended. Please contact Atlease support.', 'ORG_SUSPENDED');
  }
  next();
};

export function requirePermission(...permissions: Permission[]): RequestHandler {
  return (req, _res, next) => {
    const membership = getMembership(req);
    if (!permissions.every((p) => membership.permissions.has(p))) throw forbidden();
    next();
  };
}

export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!roles.includes(getMembership(req).role)) throw forbidden();
    next();
  };
}

export const requireSuperAdmin: RequestHandler = (req, _res, next) => {
  if (!getAuth(req).isSuperAdmin) throw forbidden('Super admin access only');
  next();
};
