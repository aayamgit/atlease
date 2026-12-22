import type { ClientSession, Types } from 'mongoose';
import { Counter } from '../../models/finance';
import { Hostel } from '../../models/property';
import { Student } from '../../models/residents';

/**
 * Gives a tenant their member ID, the hostel code and a five-digit number ("ASYN00001"), the
 * first time money is recorded for them: by then they have filled the form and paid. Runs in
 * the payment's transaction, so a payment that fails keeps the number free. A tenant keeps the
 * ID even if that payment is later cancelled, and IDs are never reused.
 */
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
  const counter = await Counter.findOneAndUpdate(
    { _id: `member:${String(hostelId)}` },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after', session },
  ).lean();
  const code = `${hostel.code}${String(counter?.seq ?? 1).padStart(5, '0')}`;
  await Student.updateOne({ _id: studentId, memberCode: null }, { $set: { memberCode: code } }, { session });
  return code;
}
