import { DEFAULT_TIMEZONE, todayISO, type HostelTransactionsDTO, type MonthTotalDTO } from '@atlease/shared';
import { Router } from 'express';
import { Types } from 'mongoose';
import { badRequest, notFound } from '../../lib/errors';
import { idOf, idParam } from '../../lib/ids';
import { authenticate, requireSuperAdmin } from '../../middleware/auth';
import { User } from '../../models/identity';
import { Payment } from '../../models/finance';
import { Hostel } from '../../models/property';
import { Student } from '../../models/residents';

/**
 * Super admin: money a hostel received, month by month (India time). Mounted at
 * /v1/platform/organizations/:orgId/hostels/:hostelId/transactions?month=YYYY-MM.
 */
export const platformTransactionsRouter = Router({ mergeParams: true });
platformTransactionsRouter.use(authenticate, requireSuperAdmin);

const MONTHS_SHOWN = 12;

/** The YYYY-MM months from `count - 1` months ago up to `month`, newest first. */
function lastMonths(month: string, count: number): string[] {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  });
}

/** Start of a YYYY-MM month in India time, as a Date. */
const monthStart = (month: string) => new Date(`${month}-01T00:00:00+05:30`);

platformTransactionsRouter.get('/', async (req, res) => {
  const params = req.params as Record<string, string>;
  const orgId = idParam(params.orgId, 'Organization');
  const hostelId = idParam(params.hostelId, 'Hostel');
  if (!(await Hostel.exists({ _id: hostelId, organizationId: orgId }))) throw notFound('Hostel');

  const thisMonth = todayISO().slice(0, 7);
  const month = typeof req.query.month === 'string' && req.query.month ? req.query.month : thisMonth;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw badRequest('month must look like 2026-12');

  const scope = { organizationId: new Types.ObjectId(orgId), hostelId: new Types.ObjectId(hostelId) };
  const months = lastMonths(thisMonth, MONTHS_SHOWN);
  const nextMonth = (() => {
    const [y, m] = month.split('-').map(Number) as [number, number];
    const d = new Date(Date.UTC(y, m, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  })();

  const [totals, payments] = await Promise.all([
    Payment.aggregate<{ _id: string; amount: number; count: number }>([
      { $match: { ...scope, status: 'success', paidAt: { $gte: monthStart(months[months.length - 1]!) } } },
      {
        $group: {
          _id: { $dateToString: { date: '$paidAt', format: '%Y-%m', timezone: DEFAULT_TIMEZONE } },
          amount: { $sum: '$amount' },
          count: { $sum: 1 },
        },
      },
    ]),
    Payment.find({ ...scope, paidAt: { $gte: monthStart(month), $lt: monthStart(nextMonth) } })
      .sort({ paidAt: -1 })
      .select('receiptNumber studentId amount mode status paidAt collectedBy')
      .lean(),
  ]);

  const [students, collectors] = await Promise.all([
    Student.find({ _id: { $in: payments.map((p) => p.studentId) } }).select('name').lean(),
    User.find({ _id: { $in: payments.flatMap((p) => (p.collectedBy ? [p.collectedBy] : [])) } }).select('name').lean(),
  ]);
  const studentName = new Map(students.map((s) => [idOf(s._id), s.name]));
  const collectorName = new Map(collectors.map((u) => [idOf(u._id), u.name ?? null]));
  const byMonth = new Map(totals.map((t) => [t._id, t]));

  const data: HostelTransactionsDTO = {
    month,
    months: months.map((m): MonthTotalDTO => ({ month: m, amount: byMonth.get(m)?.amount ?? 0, count: byMonth.get(m)?.count ?? 0 })),
    total: payments.filter((p) => p.status === 'success').reduce((sum, p) => sum + p.amount, 0),
    items: payments.map((p) => ({
      id: idOf(p._id),
      receiptNumber: p.receiptNumber,
      tenantName: studentName.get(idOf(p.studentId)) ?? 'Tenant',
      amount: p.amount,
      mode: p.mode,
      status: p.status,
      paidAt: p.paidAt.toISOString(),
      collectedBy: p.collectedBy ? (collectorName.get(idOf(p.collectedBy)) ?? null) : null,
    })),
  };
  res.json({ data });
});
