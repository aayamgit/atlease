import type { RequestHandler, Response } from 'express';
import { canAccessHostel, getMembership } from '../lib/auth-context';
import { notFound } from '../lib/errors';
import { idParam } from '../lib/ids';
import { Hostel, type HostelDoc } from '../models/property';

/**
 * Loads `:hostelId` for routes nested under a hostel. Hostels in other organizations,
 * or ones this member was not given, answer 404 so their existence is not revealed.
 */
export const loadHostel: RequestHandler = async (req, res, next) => {
  const membership = getMembership(req);
  const hostelId = idParam(req.params.hostelId, 'Hostel');
  if (!canAccessHostel(membership, hostelId)) throw notFound('Hostel');
  const hostel = await Hostel.findOne({ _id: hostelId, organizationId: membership.organizationId });
  if (!hostel) throw notFound('Hostel');
  res.locals.hostel = hostel;
  next();
};

export function getHostel(res: Response): HostelDoc {
  const hostel = res.locals.hostel as HostelDoc | undefined;
  if (!hostel) throw new Error('loadHostel middleware did not run');
  return hostel;
}
