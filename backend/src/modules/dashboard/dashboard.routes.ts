import { addDaysISO, dashboardQuerySchema, todayISO, type DashboardSummaryDTO } from '@atlease/shared';
import { Router } from 'express';
import type { Types } from 'mongoose';
import { canAccessHostel, getMembership } from '../../lib/auth-context';
import { notFound } from '../../lib/errors';
import { idOf } from '../../lib/ids';
import { parse } from '../../lib/validate';
import { requirePermission } from '../../middleware/auth';
import { Hostel, Room } from '../../models/property';
import { Stay, Student } from '../../models/residents';
import { emptyBedCounts, occupancyPct } from '../hostels/hostels.dto';
import { getCollectionsSummary } from '../billing/queries';
import { bedCountsByHostel } from '../hostels/hostels.service';

/** Mounted at /v1/dashboard behind authenticate + requireMembership. */
export const dashboardRouter = Router();

/** Occupancy and resident numbers for every hostel the member can see, or one hostel. */
dashboardRouter.get('/summary', requirePermission('hostel.read'), async (req, res) => {
  const { hostelId } = parse(dashboardQuerySchema, req.query);
  const m = getMembership(req);
  if (hostelId && !canAccessHostel(m, hostelId)) throw notFound('Hostel');

  const hostelFilter: Record<string, unknown> = { organizationId: m.organizationId, status: 'active' };
  if (hostelId) hostelFilter._id = hostelId;
  else if (m.hostelAccess !== 'all') hostelFilter._id = { $in: m.hostelIds };

  const hostels = await Hostel.find(hostelFilter).sort({ createdAt: 1 }).select('name code').lean();
  const ids = hostels.map((h) => h._id);
  const today = todayISO();

  const [bedsByHostel, roomCount, studentRows, admissionsThisMonth, checkoutsNext30Days] = await Promise.all([
    bedCountsByHostel(ids),
    Room.countDocuments({ hostelId: { $in: ids } }),
    Student.aggregate<{ _id: string; count: number }>([
      { $match: { hostelId: { $in: ids }, status: { $in: ['active', 'on_leave', 'notice', 'reserved'] } } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    Stay.countDocuments({
      hostelId: { $in: ids },
      admissionDate: { $gte: `${today.slice(0, 8)}01`, $lte: today },
      status: { $ne: 'cancelled' },
    }),
    Stay.countDocuments({
      hostelId: { $in: ids },
      status: { $in: ['active', 'notice'] },
      expectedCheckoutDate: { $gte: today, $lte: addDaysISO(today, 30) },
    }),
  ]);

  const total = emptyBedCounts();
  const perHostel = hostels.map((h: { _id: Types.ObjectId; name: string; code: string }) => {
    const beds = bedsByHostel.get(idOf(h._id)) ?? emptyBedCounts();
    for (const key of Object.keys(total) as Array<keyof typeof total>) total[key] += beds[key];
    return { id: idOf(h._id), name: h.name, code: h.code, beds, occupancyPct: occupancyPct(beds) };
  });
  const students = new Map(studentRows.map((r) => [r._id, r.count]));
  const count = (status: string) => students.get(status) ?? 0;

  const summary: DashboardSummaryDTO = {
    hostelCount: hostels.length,
    roomCount,
    beds: total,
    occupancyPct: occupancyPct(total),
    students: {
      active: count('active') + count('on_leave') + count('notice'),
      reserved: count('reserved'),
      onNotice: count('notice'),
    },
    admissionsThisMonth,
    checkoutsNext30Days,
    hostels: perHostel,
    finance: m.permissions.has('fee.read') ? await getCollectionsSummary(m, { hostelId }) : null,
  };
  res.json({ data: summary });
});
