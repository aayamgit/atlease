import type { ClientSession, Types } from 'mongoose';
import { financialYear } from '../../lib/dates';
import { Counter } from '../../models/finance';

/**
 * Next invoice or receipt number for an organization, restarting every financial year:
 * "INV/2026-27/00001". Runs inside the caller's transaction, so an aborted transaction
 * gives its number back and the sequence stays gap-free.
 */
export async function nextDocumentNumber(
  organizationId: Types.ObjectId | string,
  prefix: 'INV' | 'RCPT',
  onDate: string,
  session: ClientSession,
): Promise<string> {
  const fy = financialYear(onDate);
  const counter = await Counter.findOneAndUpdate(
    { _id: `${String(organizationId)}:${prefix}:${fy}` },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after', session },
  ).lean();
  return `${prefix}/${fy}/${String(counter?.seq ?? 1).padStart(5, '0')}`;
}
