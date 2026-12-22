import { SALARY_EXPENSE_CATEGORIES, todayISO, type StaffProfileDTO, type StaffSalaryDTO } from '@atlease/shared';
import type { Types } from 'mongoose';
import { idOf, toObjectId } from '../../lib/ids';
import { Expense, StaffProfile } from '../../models/staff';

type ProfileLike = {
  membershipId: Types.ObjectId;
  designation?: string | null;
  gender?: StaffProfileDTO['gender'] | null;
  dob?: string | null;
  address?: string | null;
  localAddress?: string | null;
  emergencyPhone?: string | null;
  monthlySalary: number;
  joiningDate?: string | null;
  documents?: ReadonlyArray<{ _id: Types.ObjectId; kind: StaffProfileDTO['documents'][number]['kind']; contentType: string }> | null;
};

export const currentMonth = () => todayISO().slice(0, 7);

export function toStaffProfileDTO(p: ProfileLike): StaffProfileDTO {
  const id = idOf(p.membershipId);
  return {
    designation: p.designation ?? null,
    gender: p.gender ?? null,
    dob: p.dob ?? null,
    address: p.address ?? null,
    localAddress: p.localAddress ?? null,
    emergencyPhone: p.emergencyPhone ?? null,
    monthlySalary: p.monthlySalary,
    joiningDate: p.joiningDate ?? null,
    documents: (p.documents ?? []).map((d) => ({
      id: idOf(d._id),
      kind: d.kind,
      contentType: d.contentType,
      path: `/v1/staff/${id}/documents/${idOf(d._id)}`,
    })),
  };
}

/** Profiles by membership id. */
export async function profilesFor(organizationId: string, membershipIds: ReadonlyArray<Types.ObjectId | string>) {
  const profiles = await StaffProfile.find({ organizationId, membershipId: { $in: membershipIds.map((id) => toObjectId(String(id))) } }).lean();
  return new Map(profiles.map((p) => [idOf(p.membershipId), p]));
}

/**
 * Each member's salary for `month`: advances and salary payments made that month count towards it;
 * what is left is due at the month's end.
 */
export async function salariesFor(
  organizationId: string,
  members: ReadonlyArray<{ id: string; monthlySalary: number }>,
  month: string = currentMonth(),
): Promise<Map<string, StaffSalaryDTO>> {
  const rows = await Expense.aggregate<{ _id: { staff: Types.ObjectId; category: string }; total: number }>([
    {
      $match: {
        organizationId: toObjectId(organizationId),
        month,
        category: { $in: [...SALARY_EXPENSE_CATEGORIES] },
        staffMembershipId: { $in: members.map((m) => toObjectId(m.id)) },
      },
    },
    { $group: { _id: { staff: '$staffMembershipId', category: '$category' }, total: { $sum: '$amount' } } },
  ]);
  const paidBy = new Map<string, { advances: number; paid: number }>();
  for (const r of rows) {
    const key = idOf(r._id.staff);
    const entry = paidBy.get(key) ?? { advances: 0, paid: 0 };
    if (r._id.category === 'salary_advance') entry.advances += r.total;
    else entry.paid += r.total;
    paidBy.set(key, entry);
  }
  return new Map(
    members.map((m) => {
      const { advances, paid } = paidBy.get(m.id) ?? { advances: 0, paid: 0 };
      return [m.id, { month, salary: m.monthlySalary, advances, paid, due: Math.max(0, m.monthlySalary - advances - paid) }];
    }),
  );
}
