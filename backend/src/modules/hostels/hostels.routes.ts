import {
  bulkCreateRoomsSchema,
  createFloorSchema,
  createHostelSchema,
  createRoomSchema,
  roomListQuerySchema,
  updateBedSchema,
  updateFloorSchema,
  updateHostelSchema,
  updateRoomSchema,
} from '@atlease/shared';
import { Router } from 'express';
import { audit } from '../../lib/audit';
import { getMembership } from '../../lib/auth-context';
import { conflict, notFound } from '../../lib/errors';
import { idParam, isDuplicateKeyError } from '../../lib/ids';
import { parse } from '../../lib/validate';
import { requirePermission } from '../../middleware/auth';
import { getHostel, loadHostel } from '../../middleware/hostel-scope';
import { Floor, Hostel, Room } from '../../models/property';
import { admissionsRouter } from '../students/students.routes';
import { toFloorDTO, toHostelDTO } from './hostels.dto';
import {
  addBed,
  createRooms,
  removeBed,
  roomCountsBy,
  roomsWithBeds,
  summarizeHostels,
  updateBed,
  updateRoom,
} from './hostels.service';

/** Mounted at /v1/hostels behind authenticate + requireMembership. */
export const hostelsRouter = Router();

hostelsRouter.get('/', requirePermission('hostel.read'), async (req, res) => {
  const m = getMembership(req);
  const filter = m.hostelAccess === 'all' ? { organizationId: m.organizationId } : { organizationId: m.organizationId, _id: { $in: m.hostelIds } };
  const hostels = await Hostel.find(filter).sort({ createdAt: 1 }).lean();
  res.json({ data: await summarizeHostels(hostels) });
});

hostelsRouter.post('/', requirePermission('hostel.create'), async (req, res) => {
  const input = parse(createHostelSchema, req.body);
  const m = getMembership(req);
  try {
    const hostel = await Hostel.create({ ...input, organizationId: m.organizationId });
    await audit(req, { action: 'hostel.create', entityType: 'Hostel', entityId: hostel._id, meta: { code: hostel.code } });
    res.status(201).json({ data: toHostelDTO(hostel) });
  } catch (err) {
    if (isDuplicateKeyError(err)) throw conflict(`Hostel code ${input.code} is already used`, 'HOSTEL_CODE_TAKEN');
    throw err;
  }
});

/* ----------------------- /v1/hostels/:hostelId/... ------------------------ */

const hostelRouter = Router({ mergeParams: true });
hostelRouter.use(loadHostel);
hostelRouter.use('/admissions', admissionsRouter);
hostelsRouter.use('/:hostelId', hostelRouter);

hostelRouter.get('/', requirePermission('hostel.read'), async (_req, res) => {
  const [summary] = await summarizeHostels([getHostel(res)]);
  res.json({ data: summary });
});

hostelRouter.patch('/', requirePermission('hostel.manage'), async (req, res) => {
  const input = parse(updateHostelSchema, req.body);
  const hostel = getHostel(res);
  const { rules, ...rest } = input;
  hostel.set(rest);
  // Set nested rule fields one path at a time so fields left out keep their values.
  const { lateFee, ...otherRules } = rules ?? {};
  for (const [key, value] of Object.entries(otherRules)) {
    if (value !== undefined) hostel.set(`rules.${key}`, value);
  }
  for (const [key, value] of Object.entries(lateFee ?? {})) {
    if (value !== undefined) hostel.set(`rules.lateFee.${key}`, value);
  }
  await hostel.save();
  await audit(req, { action: 'hostel.update', entityType: 'Hostel', entityId: hostel._id, meta: { fields: Object.keys(input) } });
  res.json({ data: toHostelDTO(hostel) });
});

/* --------------------------------- floors --------------------------------- */

hostelRouter.get('/floors', requirePermission('hostel.read'), async (_req, res) => {
  const hostel = getHostel(res);
  const floors = await Floor.find({ hostelId: hostel._id }).sort({ block: 1, level: 1 }).lean();
  const counts = await roomCountsBy('floorId', floors.map((f) => f._id));
  res.json({ data: floors.map((f) => toFloorDTO(f, counts.get(String(f._id)) ?? 0)) });
});

hostelRouter.post('/floors', requirePermission('room.manage'), async (req, res) => {
  const input = parse(createFloorSchema, req.body);
  const hostel = getHostel(res);
  try {
    const floor = await Floor.create({ ...input, organizationId: hostel.organizationId, hostelId: hostel._id });
    res.status(201).json({ data: toFloorDTO(floor, 0) });
  } catch (err) {
    if (isDuplicateKeyError(err)) throw conflict(`A floor named "${input.name}" already exists`, 'FLOOR_EXISTS');
    throw err;
  }
});

hostelRouter.patch('/floors/:floorId', requirePermission('room.manage'), async (req, res) => {
  const input = parse(updateFloorSchema, req.body);
  const hostel = getHostel(res);
  const floorId = idParam(req.params.floorId, 'Floor');
  try {
    const floor = await Floor.findOneAndUpdate({ _id: floorId, hostelId: hostel._id }, { $set: input }, { returnDocument: 'after' }).lean();
    if (!floor) throw notFound('Floor');
    const counts = await roomCountsBy('floorId', [floor._id]);
    res.json({ data: toFloorDTO(floor, counts.get(floorId) ?? 0) });
  } catch (err) {
    if (isDuplicateKeyError(err)) throw conflict('Another floor already has that name', 'FLOOR_EXISTS');
    throw err;
  }
});

hostelRouter.delete('/floors/:floorId', requirePermission('room.manage'), async (req, res) => {
  const hostel = getHostel(res);
  const floorId = idParam(req.params.floorId, 'Floor');
  if (await Room.exists({ floorId, hostelId: hostel._id })) {
    throw conflict('Move or delete the rooms on this floor first', 'FLOOR_NOT_EMPTY');
  }
  const deleted = await Floor.deleteOne({ _id: floorId, hostelId: hostel._id });
  if (deleted.deletedCount === 0) throw notFound('Floor');
  res.status(204).end();
});

/* ---------------------------------- rooms --------------------------------- */

hostelRouter.get('/rooms', requirePermission('hostel.read'), async (req, res) => {
  const { floorId } = parse(roomListQuerySchema, req.query);
  const hostel = getHostel(res);
  const rooms = await Room.find({ hostelId: hostel._id, ...(floorId ? { floorId } : {}) })
    .collation({ locale: 'en', numericOrdering: true })
    .sort({ number: 1 })
    .lean();
  res.json({ data: await roomsWithBeds(rooms) });
});

hostelRouter.post('/rooms', requirePermission('room.manage'), async (req, res) => {
  const { number, ...template } = parse(createRoomSchema, req.body);
  const [room] = await createRooms(getHostel(res), { ...template, numbers: [number] });
  res.status(201).json({ data: room });
});

hostelRouter.post('/rooms/bulk', requirePermission('room.manage'), async (req, res) => {
  const input = parse(bulkCreateRoomsSchema, req.body);
  const rooms = await createRooms(getHostel(res), input);
  await audit(req, {
    action: 'room.bulk_create',
    entityType: 'Hostel',
    entityId: getHostel(res)._id,
    meta: { count: rooms.length, numbers: input.numbers },
  });
  res.status(201).json({ data: rooms });
});

hostelRouter.patch('/rooms/:roomId', requirePermission('room.manage'), async (req, res) => {
  const input = parse(updateRoomSchema, req.body);
  const room = await updateRoom(getHostel(res), idParam(req.params.roomId, 'Room'), input);
  res.json({ data: room });
});

hostelRouter.post('/rooms/:roomId/beds', requirePermission('room.manage'), async (req, res) => {
  const bed = await addBed(getHostel(res), idParam(req.params.roomId, 'Room'));
  res.status(201).json({ data: bed });
});

/* ---------------------------------- beds ---------------------------------- */

hostelRouter.patch('/beds/:bedId', requirePermission('room.manage'), async (req, res) => {
  const input = parse(updateBedSchema, req.body);
  const bed = await updateBed(getHostel(res), idParam(req.params.bedId, 'Bed'), input);
  res.json({ data: bed });
});

hostelRouter.delete('/beds/:bedId', requirePermission('room.manage'), async (req, res) => {
  const bedId = idParam(req.params.bedId, 'Bed');
  await removeBed(getHostel(res), bedId);
  await audit(req, { action: 'bed.remove', entityType: 'Bed', entityId: bedId });
  res.status(204).end();
});
