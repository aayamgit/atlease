import {
  createExpenseSchema,
  expenseListQuerySchema,
  SALARY_EXPENSE_CATEGORIES,
  STAFF_ROLES,
  type ExpenseCategory,
  type ExpensePayMode,
  type ExpenseDTO,
  type ExpensesMonthDTO,
} from '@atlease/shared';
import { Router } from 'express';
import type { Types } from 'mongoose';
import { audit } from '../../lib/audit';
import { canAccessHostel, getAuth, getMembership, type MembershipContext } from '../../lib/auth-context';
import { badRequest, notFound } from '../../lib/errors';
import { idOf, idParam } from '../../lib/ids';
import { parse } from '../../lib/validate';
import { requirePermission } from '../../middleware/auth';
import { Membership, User } from '../../models/identity';
import { Hostel } from '../../models/property';
import { Expense } from '../../models/staff';
import { currentMonth, profilesFor, salariesFor } from '../staff/staff.service';

type ExpenseLike = {
  _id: Types.ObjectId;
  category: ExpenseCategory;
  amount: number;
  date: string;
  hostelId?: Types.ObjectId | null;
  staffMembershipId?: Types.ObjectId | null;
  party?: string | null;
  payMode?: ExpensePayMode | null;
  note?: string | null;
  createdAt: Date;
};

/** Expenses with their hostel and staff names. */
async function toExpenseDTOs(expenses: ExpenseLike[]): Promise<ExpenseDTO[]> {
  const hostelIds = [...new Set(expenses.flatMap((e) => (e.hostelId ? [idOf(e.hostelId)] : [])))];
  const staffIds = [...new Set(expenses.flatMap((e) => (e.staffMembershipId ? [idOf(e.staffMembershipId)] : [])))];
  const [hostels, memberships] = await Promise.all([
    Hostel.find({ _id: { $in: hostelIds } }).select('name').lean(),
    Membership.find({ _id: { $in: staffIds } }).select('userId').lean(),
  ]);
  const users = await User.find({ _id: { $in: memberships.map((m) => m.userId) } }).select('name').lean();
  const userName = new Map(users.map((u) => [idOf(u._id), u.name ?? null]));
  const staffName = new Map(memberships.map((m) => [idOf(m._id), userName.get(idOf(m.userId)) ?? null]));
  const hostelName = new Map(hostels.map((h) => [idOf(h._id), h.name]));
  return expenses.map((e) => ({
    id: idOf(e._id),
    category: e.category,
    amount: e.amount,
    date: e.date,
    hostel: e.hostelId ? { id: idOf(e.hostelId), name: hostelName.get(idOf(e.hostelId)) ?? '' } : null,
    staff: e.staffMembershipId ? { id: idOf(e.staffMembershipId), name: staffName.get(idOf(e.staffMembershipId)) ?? null } : null,
    party: e.party ?? null,
    payMode: e.payMode ?? null,
    note: e.note ?? null,
    createdAt: e.createdAt.toISOString(),
  }));
}

/** Salaries still to pay for the month, across the business's active staff. */
async function salaryDue(m: MembershipContext, month: string): Promise<number> {
  const staff = await Membership.find({ organizationId: m.organizationId, role: { $in: STAFF_ROLES }, status: 'active' }).select('_id').lean();
  const profiles = await profilesFor(m.organizationId, staff.map((s) => s._id));
  const salaries = await salariesFor(
    m.organizationId,
    staff.map((s) => ({ id: idOf(s._id), monthlySalary: profiles.get(idOf(s._id))?.monthlySalary ?? 0 })),
    month,
  );
  return [...salaries.values()].reduce((sum, s) => sum + s.due, 0);
}

/** Mounted at /v1/expenses behind authenticate + requireMembership. */
export const expensesRouter = Router();

/** A month's spending (`?month=YYYY-MM`, default this month), optionally for one hostel or staff member. */
expensesRouter.get('/', requirePermission('expense.manage'), async (req, res) => {
  const query = parse(expenseListQuerySchema, req.query);
  const m = getMembership(req);
  const month = query.month ?? currentMonth();
  const expenses = await Expense.find({
    organizationId: m.organizationId,
    month,
    ...(query.hostelId ? { hostelId: query.hostelId } : {}),
    ...(query.staffId ? { staffMembershipId: query.staffId } : {}),
  })
    .sort({ date: -1, createdAt: -1 })
    .lean();
  const byCategory: Partial<Record<ExpenseCategory, number>> = {};
  for (const e of expenses) byCategory[e.category] = (byCategory[e.category] ?? 0) + e.amount;
  const data: ExpensesMonthDTO = {
    month,
    total: expenses.reduce((sum, e) => sum + e.amount, 0),
    byCategory,
    salaryDue: await salaryDue(m, month),
    expenses: await toExpenseDTOs(expenses),
  };
  res.json({ data });
});

expensesRouter.post('/', requirePermission('expense.manage'), async (req, res) => {
  const input = parse(createExpenseSchema, req.body);
  const m = getMembership(req);
  if (input.hostelId) {
    const hostel = await Hostel.exists({ _id: input.hostelId, organizationId: m.organizationId });
    if (!hostel || !canAccessHostel(m, input.hostelId)) throw notFound('Hostel');
  }
  const isSalary = (SALARY_EXPENSE_CATEGORIES as readonly string[]).includes(input.category);
  if (input.staffId) {
    const staff = await Membership.exists({ _id: input.staffId, organizationId: m.organizationId, role: { $in: STAFF_ROLES } });
    if (!staff) throw notFound('Staff member');
  }
  if (!isSalary && input.staffId) throw badRequest('Only salary and advances are paid to a staff member', 'VALIDATION_ERROR');

  const expense = await Expense.create({
    organizationId: m.organizationId,
    hostelId: input.hostelId,
    category: input.category,
    amount: input.amount,
    date: input.date,
    month: input.date.slice(0, 7),
    staffMembershipId: input.staffId,
    // Salary goes to a staff member; everything else to a named party.
    party: isSalary ? undefined : input.party,
    payMode: input.payMode,
    note: input.note,
    createdBy: getAuth(req).userId,
  });
  await audit(req, { action: 'expense.add', entityType: 'Expense', entityId: expense._id, meta: { category: input.category, amount: input.amount } });
  const [dto] = await toExpenseDTOs([expense.toObject()]);
  res.status(201).json({ data: dto });
});

expensesRouter.delete('/:expenseId', requirePermission('expense.manage'), async (req, res) => {
  const m = getMembership(req);
  const expenseId = idParam(req.params.expenseId, 'Expense');
  const removed = await Expense.findOneAndDelete({ _id: expenseId, organizationId: m.organizationId });
  if (!removed) throw notFound('Expense');
  await audit(req, {
    action: 'expense.delete',
    entityType: 'Expense',
    entityId: expenseId,
    meta: { category: removed.category, amount: removed.amount, date: removed.date },
  });
  res.status(204).end();
});
