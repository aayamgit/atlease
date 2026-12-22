import { STAFF_ROLES } from '@atlease/shared';
import type { ClientSession, Types } from 'mongoose';
import { idOf } from '../../lib/ids';
import { logger } from '../../lib/logger';
import { Counter } from '../../models/finance';
import { Membership, Organization } from '../../models/identity';
import { Hostel } from '../../models/property';
import { Student } from '../../models/residents';

/*
 * Member IDs: the hostel code and a five-digit number, one series per hostel, shared by
 * everyone in it. The owner gets 00001 when the hostel is made, staff the next numbers when
 * they are added, and tenants theirs at the first payment (after the form and the money).
 * Numbers are never reused, and a person keeps their ID if they leave.
 */

async function nextMemberCode(hostel: { _id: Types.ObjectId; code: string }, session?: ClientSession): Promise<string> {
  const counter = await Counter.findOneAndUpdate(
    { _id: `member:${idOf(hostel._id)}` },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after', ...(session ? { session } : {}) },
  ).lean();
  return `${hostel.code}${String(counter?.seq ?? 1).padStart(5, '0')}`;
}

/** A tenant's ID, given inside the transaction that records their first payment. */
export async function assignMemberCode(
  studentId: Types.ObjectId | string,
  hostelId: Types.ObjectId | string | null | undefined,
  session: ClientSession,
): Promise<string | null> {
  if (!hostelId) return null;
  const student = await Student.findById(studentId).select('memberCode').session(session).lean();
  if (!student || student.memberCode) return student?.memberCode ?? null;
  const hostel = await Hostel.findById(hostelId).select('code').session(session).lean();
  if (!hostel) return null;
  const code = await nextMemberCode(hostel, session);
  await Student.updateOne({ _id: studentId, memberCode: null }, { $set: { memberCode: code } }, { session });
  return code;
}

/**
 * Gives the owner and staff of a business an ID in every hostel they work in and have none for
 * yet: the owner first, then staff in the order they joined. Safe to run any number of times.
 */
export async function syncStaffMemberCodes(organizationId: Types.ObjectId | string): Promise<void> {
  const [hostels, memberships] = await Promise.all([
    Hostel.find({ organizationId }).select('code').sort({ createdAt: 1 }).lean(),
    Membership.find({ organizationId, role: { $in: ['owner', ...STAFF_ROLES] }, status: { $ne: 'archived' } })
      .select('role hostelAccess hostelIds memberCodes createdAt')
      .sort({ createdAt: 1 })
      .lean(),
  ]);
  const ordered = [...memberships.filter((m) => m.role === 'owner'), ...memberships.filter((m) => m.role !== 'owner')];
  for (const hostel of hostels) {
    const hostelId = idOf(hostel._id);
    for (const m of ordered) {
      const works = m.role === 'owner' || m.hostelAccess === 'all' || m.hostelIds.some((h) => idOf(h) === hostelId);
      if (!works || (m.memberCodes ?? []).some((c) => idOf(c.hostelId) === hostelId)) continue;
      const code = await nextMemberCode(hostel);
      await Membership.updateOne(
        { _id: m._id, 'memberCodes.hostelId': { $ne: hostel._id } },
        { $push: { memberCodes: { hostelId: hostel._id, code } } },
      );
    }
  }
}

/** At start-up: IDs for owners and staff added before member IDs existed. */
export async function backfillMemberCodes(): Promise<void> {
  const orgs = await Organization.find().select('_id').lean();
  for (const org of orgs) {
    await syncStaffMemberCodes(org._id).catch((err: unknown) => logger.error({ err, org: idOf(org._id) }, 'Could not give member IDs'));
  }
}
