import {
  dateQuerySchema,
  mealQuerySchema,
  recordMovementSchema,
  saveMealAttendanceSchema,
  saveNightAttendanceSchema,
  todayISO,
  updateMenuSchema,
  WEEKDAYS,
  type DailyTenantDTO,
  type InOutDTO,
  type MealAttendanceDTO,
  type MessMenuDTO,
  type MovementDTO,
  type NightAttendanceDTO,
  type NightStatus,
} from '@atlease/shared';
import { Router } from 'express';
import type { Types } from 'mongoose';
import { audit } from '../../lib/audit';
import { getAuth, getMembership } from '../../lib/auth-context';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { idOf, toObjectId } from '../../lib/ids';
import { parse } from '../../lib/validate';
import { requirePermission } from '../../middleware/auth';
import { getHostel } from '../../middleware/hostel-scope';
import { MealAttendance, MessMenu, Movement, NightAttendance } from '../../models/daily';
import { User } from '../../models/identity';
import { Bed, type HostelDoc } from '../../models/property';
import { Student } from '../../models/residents';

/** Tenants who live in the hostel now (on leave and on notice included). */
async function residentsOf(hostel: HostelDoc): Promise<DailyTenantDTO[]> {
  const students = await Student.find({ hostelId: hostel._id, status: { $in: ['active', 'on_leave', 'notice'] } })
    .select('name currentBedId')
    .sort({ name: 1 })
    .lean();
  const beds = await Bed.find({ _id: { $in: students.flatMap((s) => (s.currentBedId ? [s.currentBedId] : [])) } }).select('label').lean();
  const label = new Map(beds.map((b) => [idOf(b._id), b.label]));
  return students.map((s) => ({ id: idOf(s._id), name: s.name, bedLabel: s.currentBedId ? (label.get(idOf(s.currentBedId)) ?? null) : null }));
}

/** "2026-12-22" -> "tue" */
function weekdayOf(date: string) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return WEEKDAYS[(day + 6) % 7] ?? 'mon';
}

/** Mounted at /v1/hostels/:hostelId behind loadHostel. */
export const dailyRouter = Router({ mergeParams: true });

/* ---------------------------------- mess ---------------------------------- */

dailyRouter.get('/mess/menu', requirePermission('hostel.read'), async (_req, res) => {
  const hostel = getHostel(res);
  const menu = await MessMenu.findOne({ hostelId: hostel._id }).lean();
  const data: MessMenuDTO = { hostelId: idOf(hostel._id), days: (menu?.days ?? {}) as MessMenuDTO['days'], updatedAt: menu?.updatedAt?.toISOString() ?? null };
  res.json({ data });
});

/** The mess is only for places that serve food (asked when the hostel is added). */
function assertMessOn(hostel: HostelDoc): void {
  if (hostel.messEnabled === false) throw conflict('This hostel has no mess. Turn it on in the hostel settings first.', 'MESS_OFF');
}

dailyRouter.put('/mess/menu', requirePermission('mess.manage'), async (req, res) => {
  const input = parse(updateMenuSchema, req.body);
  const hostel = getHostel(res);
  assertMessOn(hostel);
  // Keep only filled-in dishes.
  const days: Record<string, Record<string, string>> = {};
  for (const [day, meals] of Object.entries(input.days)) {
    const filled = Object.fromEntries(Object.entries(meals ?? {}).filter(([, dish]) => typeof dish === 'string' && dish.length > 0)) as Record<string, string>;
    if (Object.keys(filled).length > 0) days[day] = filled;
  }
  const menu = await MessMenu.findOneAndUpdate(
    { hostelId: hostel._id },
    { $set: { days, updatedBy: getAuth(req).userId }, $setOnInsert: { organizationId: hostel.organizationId } },
    { upsert: true, returnDocument: 'after' },
  ).lean();
  await audit(req, { action: 'mess.menu.update', entityType: 'Hostel', entityId: hostel._id });
  res.json({ data: { hostelId: idOf(hostel._id), days, updatedAt: menu?.updatedAt?.toISOString() ?? null } satisfies MessMenuDTO });
});

dailyRouter.get('/mess/attendance', requirePermission('mess.manage'), async (req, res) => {
  const { date, meal } = parse(mealQuerySchema, req.query);
  const hostel = getHostel(res);
  const [tenants, record, menu] = await Promise.all([
    residentsOf(hostel),
    MealAttendance.findOne({ hostelId: hostel._id, date, meal }).lean(),
    MessMenu.findOne({ hostelId: hostel._id }).lean(),
  ]);
  const ate = new Set((record?.studentIds ?? []).map(idOf));
  const days = (menu?.days ?? {}) as MessMenuDTO['days'];
  const data: MealAttendanceDTO = {
    date,
    meal,
    tenants: tenants.map((t) => ({ ...t, ate: ate.has(t.id) })),
    count: tenants.filter((t) => ate.has(t.id)).length,
    menu: days[weekdayOf(date)]?.[meal] ?? null,
  };
  res.json({ data });
});

dailyRouter.put('/mess/attendance', requirePermission('mess.manage'), async (req, res) => {
  const input = parse(saveMealAttendanceSchema, req.body);
  const hostel = getHostel(res);
  assertMessOn(hostel);
  if (input.date > todayISO()) throw badRequest('Meals can only be marked for today or earlier', 'VALIDATION_ERROR');
  const residents = new Set((await residentsOf(hostel)).map((t) => t.id));
  const studentIds = [...new Set(input.studentIds)].filter((id) => residents.has(id));
  await MealAttendance.updateOne(
    { hostelId: hostel._id, date: input.date, meal: input.meal },
    { $set: { studentIds, updatedBy: getAuth(req).userId }, $setOnInsert: { organizationId: hostel.organizationId } },
    { upsert: true },
  );
  res.json({ data: { count: studentIds.length } });
});

/* -------------------------------- in and out ------------------------------- */

async function movementDTOs(movements: Array<{ _id: Types.ObjectId; studentId: Types.ObjectId; type: 'in' | 'out'; at: Date; note?: string | null; recordedBy: Types.ObjectId }>, tenants: Map<string, DailyTenantDTO>): Promise<MovementDTO[]> {
  const users = await User.find({ _id: { $in: movements.map((m) => m.recordedBy) } }).select('name').lean();
  const userName = new Map(users.map((u) => [idOf(u._id), u.name ?? null]));
  return movements.map((m) => ({
    id: idOf(m._id),
    student: tenants.get(idOf(m.studentId)) ?? { id: idOf(m.studentId), name: 'Tenant', bedLabel: null },
    type: m.type,
    at: m.at.toISOString(),
    note: m.note ?? null,
    recordedBy: userName.get(idOf(m.recordedBy)) ?? null,
  }));
}

dailyRouter.get('/in-out', requirePermission('attendance.manage'), async (req, res) => {
  const { date = todayISO() } = parse(dateQuerySchema, req.query);
  const hostel = getHostel(res);
  const tenants = await residentsOf(hostel);
  const byId = new Map(tenants.map((t) => [t.id, t]));
  // The last movement of each tenant tells whether they are out now.
  const last = await Movement.aggregate<{ _id: Types.ObjectId; type: 'in' | 'out'; at: Date }>([
    { $match: { hostelId: hostel._id, studentId: { $in: tenants.map((t) => toObjectId(t.id)) } } },
    { $sort: { at: -1 } },
    { $group: { _id: '$studentId', type: { $first: '$type' }, at: { $first: '$at' } } },
  ]);
  const lastBy = new Map(last.map((l) => [idOf(l._id), l]));
  const today = await Movement.find({ hostelId: hostel._id, date }).sort({ at: -1 }).lean();
  const outCount = new Map<string, number>();
  for (const m of today) if (m.type === 'out') outCount.set(idOf(m.studentId), (outCount.get(idOf(m.studentId)) ?? 0) + 1);

  const rows = tenants.map((t) => {
    const l = lastBy.get(t.id);
    return { ...t, out: l?.type === 'out', lastAt: l?.at.toISOString() ?? null, outCountToday: outCount.get(t.id) ?? 0 };
  });
  const data: InOutDTO = {
    date,
    tenants: rows,
    outNow: rows.filter((r) => r.out).length,
    movements: await movementDTOs(today, byId),
  };
  res.json({ data });
});

dailyRouter.post('/in-out', requirePermission('attendance.manage'), async (req, res) => {
  const input = parse(recordMovementSchema, req.body);
  const hostel = getHostel(res);
  const tenants = await residentsOf(hostel);
  const tenant = tenants.find((t) => t.id === input.studentId);
  if (!tenant) throw notFound('Tenant');
  const now = new Date();
  const movement = await Movement.create({
    organizationId: hostel.organizationId,
    hostelId: hostel._id,
    studentId: input.studentId,
    type: input.type,
    at: now,
    date: todayISO(),
    note: input.note,
    recordedBy: getAuth(req).userId,
  });
  const [dto] = await movementDTOs([movement.toObject()], new Map([[tenant.id, tenant]]));
  res.status(201).json({ data: dto });
});

/* ----------------------------- night roll call ----------------------------- */

dailyRouter.get('/night-attendance', requirePermission('attendance.manage'), async (req, res) => {
  const { date = todayISO() } = parse(dateQuerySchema, req.query);
  const hostel = getHostel(res);
  const [tenants, record] = await Promise.all([residentsOf(hostel), NightAttendance.findOne({ hostelId: hostel._id, date }).lean()]);
  const statusOf = new Map((record?.records ?? []).map((r) => [idOf(r.studentId), r.status as NightStatus]));
  const rows = tenants.map((t) => ({ ...t, status: statusOf.get(t.id) ?? null }));
  const count = (s: NightStatus) => rows.filter((r) => r.status === s).length;
  const data: NightAttendanceDTO = {
    date,
    tenants: rows,
    present: count('present'),
    absent: count('absent'),
    leave: count('leave'),
    unmarked: rows.filter((r) => r.status === null).length,
  };
  res.json({ data });
});

dailyRouter.put('/night-attendance', requirePermission('attendance.manage'), async (req, res) => {
  const input = parse(saveNightAttendanceSchema, req.body);
  const hostel = getHostel(res);
  if (input.date > todayISO()) throw badRequest('Roll call can only be taken for today or earlier', 'VALIDATION_ERROR');
  const residents = new Set((await residentsOf(hostel)).map((t) => t.id));
  const records = input.records.filter((r) => residents.has(r.studentId));
  await NightAttendance.updateOne(
    { hostelId: hostel._id, date: input.date },
    { $set: { records, updatedBy: getAuth(req).userId }, $setOnInsert: { organizationId: hostel.organizationId } },
    { upsert: true },
  );
  res.json({ data: { saved: records.length } });
});
