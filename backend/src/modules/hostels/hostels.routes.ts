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
  HOSTEL_PHOTO_CATEGORY_LABELS,
  MAX_HOSTEL_PHOTOS,
  MAX_PHOTO_BYTES,
  MAX_PHOTOS_BY_CATEGORY,
  PHOTO_CONTENT_TYPES,
  photoUploadQuerySchema,
} from '@atlease/shared';
import express, { Router } from 'express';
import { Types } from 'mongoose';
import { audit } from '../../lib/audit';
import { getAuth, getMembership } from '../../lib/auth-context';
import { AppError, badRequest, conflict, notFound } from '../../lib/errors';
import { idOf, idParam, isDuplicateKeyError } from '../../lib/ids';
import { sniffImageType, storage, storageKey } from '../../lib/storage';
import { syncStaffMemberCodes } from '../members/member-codes';
import { freeHostelCode } from './hostel-code';
import { parse } from '../../lib/validate';
import { requirePermission } from '../../middleware/auth';
import { getHostel, loadHostel } from '../../middleware/hostel-scope';
import { Floor, Hostel, Room } from '../../models/property';
import { admissionsRouter } from '../students/students.routes';
import { dailyRouter } from '../daily/daily.routes';
import { hostelInvitesRouter } from '../invites/invites.routes';
import { toFloorDTO, toHostelDTO } from './hostels.dto';
import {
  addBed,
  createRooms,
  removeBed,
  removeRoom,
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
  const code = input.code ?? (await freeHostelCode(input.name));
  const phones = input.contactPhones ?? (input.contactPhone ? [input.contactPhone] : undefined);
  try {
    const hostel = await Hostel.create({
      ...input,
      code,
      contactPhones: phones,
      contactPhone: phones?.[0],
      organizationId: m.organizationId,
    });
    await syncStaffMemberCodes(m.organizationId);
    await audit(req, { action: 'hostel.create', entityType: 'Hostel', entityId: hostel._id, meta: { code: hostel.code } });
    res.status(201).json({ data: toHostelDTO(hostel) });
  } catch (err) {
    if (isDuplicateKeyError(err)) throw conflict(`Hostel code ${code} is already used`, 'HOSTEL_CODE_TAKEN');
    throw err;
  }
});

/* ----------------------- /v1/hostels/:hostelId/... ------------------------ */

const hostelRouter = Router({ mergeParams: true });
hostelRouter.use(loadHostel);
hostelRouter.use('/admissions', admissionsRouter);
hostelRouter.use('/invites', hostelInvitesRouter);
hostelRouter.use(dailyRouter);
hostelsRouter.use('/:hostelId', hostelRouter);

hostelRouter.get('/', requirePermission('hostel.read'), async (_req, res) => {
  const [summary] = await summarizeHostels([getHostel(res)]);
  res.json({ data: summary });
});

hostelRouter.patch('/', requirePermission('hostel.manage'), async (req, res) => {
  const input = parse(updateHostelSchema, req.body);
  const hostel = getHostel(res);
  const { rules, contactPhones, contactPhone, ...rest } = input;
  hostel.set(rest);
  // contactPhone is always the first of contactPhones.
  if (contactPhones) {
    hostel.set({ contactPhones, contactPhone: contactPhones[0] });
  } else if (contactPhone) {
    const others = (hostel.contactPhones ?? []).slice(1).filter((p) => p !== contactPhone);
    hostel.set({ contactPhones: [contactPhone, ...others], contactPhone });
  }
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

/* --------------------------------- photos --------------------------------- */

/**
 * Upload one photo: the request body is the image itself (JPEG, PNG or WebP, up to 5 MB),
 * with its Content-Type header, and `?category=exterior|rooms|mess|office`. Returns the updated hostel.
 */
hostelRouter.post(
  '/photos',
  requirePermission('hostel.manage'),
  express.raw({ type: [...PHOTO_CONTENT_TYPES], limit: MAX_PHOTO_BYTES }),
  async (req, res) => {
    const hostel = getHostel(res);
    if (!storage.isConfigured()) throw new AppError(503, 'STORAGE_NOT_CONFIGURED', 'Photo upload is not set up on this server yet.');
    const { category } = parse(photoUploadQuerySchema, req.query);
    const body: unknown = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0) {
      throw badRequest('Send a JPEG, PNG or WebP image of up to 5 MB', 'INVALID_PHOTO');
    }
    const contentType = sniffImageType(body);
    if (!contentType) throw badRequest('This file is not a JPEG, PNG or WebP image', 'INVALID_PHOTO');
    const tooMany = () =>
      conflict(
        `Add up to ${MAX_PHOTOS_BY_CATEGORY[category]} ${HOSTEL_PHOTO_CATEGORY_LABELS[category].toLowerCase()} photos`,
        'TOO_MANY_PHOTOS',
      );
    if (hostel.photos.filter((p) => p.category === category).length >= MAX_PHOTOS_BY_CATEGORY[category]) throw tooMany();

    const photoId = new Types.ObjectId();
    const ext = contentType === 'image/jpeg' ? 'jpg' : contentType.slice('image/'.length);
    const key = storageKey(`hostels/${idOf(hostel._id)}/${category}-${idOf(photoId)}.${ext}`);
    await storage.put(key, body, contentType);

    // Add with a guard on the counts, so parallel uploads cannot pass the limits.
    const updated = await Hostel.findOneAndUpdate(
      {
        _id: hostel._id,
        [`photos.${MAX_HOSTEL_PHOTOS - 1}`]: { $exists: false },
        $expr: {
          $lt: [
            { $size: { $filter: { input: { $ifNull: ['$photos', []] }, cond: { $eq: ['$$this.category', category] } } } },
            MAX_PHOTOS_BY_CATEGORY[category],
          ],
        },
      },
      { $push: { photos: { _id: photoId, key, category, contentType, size: body.length, uploadedBy: getAuth(req).userId } } },
      { returnDocument: 'after' },
    );
    if (!updated) {
      await storage.delete(key);
      throw tooMany();
    }
    await audit(req, { action: 'hostel.photo.add', entityType: 'Hostel', entityId: hostel._id, meta: { photoId: idOf(photoId), category } });
    res.status(201).json({ data: toHostelDTO(updated) });
  },
);

/** Streams a photo. The bucket is private, so photos are only seen by people with hostel access. */
hostelRouter.get('/photos/:photoId', requirePermission('hostel.read'), async (req, res) => {
  const hostel = getHostel(res);
  const photoId = idParam(req.params.photoId, 'Photo');
  const photo = hostel.photos.find((p) => idOf(p._id) === photoId);
  if (!photo) throw notFound('Photo');
  const object = await storage.get(photo.key);
  res.setHeader('Content-Type', photo.contentType);
  if (object.size !== undefined) res.setHeader('Content-Length', String(object.size));
  // A photo never changes under the same id, so the app may keep it.
  res.setHeader('Cache-Control', 'private, max-age=604800, immutable');
  object.body.on('error', () => res.destroy());
  object.body.pipe(res);
});

hostelRouter.delete('/photos/:photoId', requirePermission('hostel.manage'), async (req, res) => {
  const hostel = getHostel(res);
  const photoId = idParam(req.params.photoId, 'Photo');
  const photo = hostel.photos.find((p) => idOf(p._id) === photoId);
  if (!photo) throw notFound('Photo');
  const updated = await Hostel.findOneAndUpdate(
    { _id: hostel._id },
    { $pull: { photos: { _id: photo._id } } },
    { returnDocument: 'after' },
  );
  await storage.delete(photo.key);
  await audit(req, { action: 'hostel.photo.remove', entityType: 'Hostel', entityId: hostel._id, meta: { photoId } });
  res.json({ data: toHostelDTO(updated ?? hostel) });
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

hostelRouter.delete('/rooms/:roomId', requirePermission('room.manage'), async (req, res) => {
  const roomId = idParam(req.params.roomId, 'Room');
  const { number } = await removeRoom(getHostel(res), roomId);
  await audit(req, { action: 'room.delete', entityType: 'Room', entityId: roomId, meta: { number } });
  res.status(204).end();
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
