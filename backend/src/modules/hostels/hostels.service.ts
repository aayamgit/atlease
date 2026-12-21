import {
  bedCodeForIndex,
  MANUAL_BED_STATUSES,
  ROOM_TYPE_CAPACITY,
  type BedCountsDTO,
  type BedStatus,
  type BulkCreateRoomsInput,
  type HostelSummaryDTO,
  type RoomDTO,
  type UpdateBedInput,
  type UpdateRoomInput,
} from '@atlease/shared';
import type { Types } from 'mongoose';
import { withTransaction } from '../../lib/db';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { idOf } from '../../lib/ids';
import { Bed, Floor, Room, type HostelDoc } from '../../models/property';
import { Student } from '../../models/residents';
import {
  compareBedCodes,
  emptyBedCounts,
  occupancyPct,
  toBedDTO,
  toHostelDTO,
  toRoomDTO,
  type HostelLike,
  type RoomLike,
} from './hostels.dto';

export async function bedCountsByHostel(hostelIds: Types.ObjectId[]): Promise<Map<string, BedCountsDTO>> {
  const rows = await Bed.aggregate<{ _id: { hostelId: Types.ObjectId; status: BedStatus }; count: number }>([
    { $match: { hostelId: { $in: hostelIds }, deletedAt: null } },
    { $group: { _id: { hostelId: '$hostelId', status: '$status' }, count: { $sum: 1 } } },
  ]);
  const byHostel = new Map<string, BedCountsDTO>();
  for (const row of rows) {
    const key = idOf(row._id.hostelId);
    const counts = byHostel.get(key) ?? emptyBedCounts();
    counts[row._id.status] += row.count;
    counts.total += row.count;
    byHostel.set(key, counts);
  }
  return byHostel;
}

export async function roomCountsBy(
  field: 'hostelId' | 'floorId',
  ids: Types.ObjectId[],
): Promise<Map<string, number>> {
  const rows = await Room.aggregate<{ _id: Types.ObjectId; count: number }>([
    { $match: { [field]: { $in: ids } } },
    { $group: { _id: `$${field}`, count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [idOf(r._id), r.count]));
}

export async function summarizeHostels(hostels: HostelLike[]): Promise<HostelSummaryDTO[]> {
  const ids = hostels.map((h) => h._id);
  const [beds, rooms] = await Promise.all([bedCountsByHostel(ids), roomCountsBy('hostelId', ids)]);
  return hostels.map((h) => {
    const counts = beds.get(idOf(h._id)) ?? emptyBedCounts();
    return {
      ...toHostelDTO(h),
      roomCount: rooms.get(idOf(h._id)) ?? 0,
      beds: counts,
      occupancyPct: occupancyPct(counts),
    };
  });
}

/** Rooms with their beds (sorted A, B, C...) and the name of whoever holds each bed. */
export async function roomsWithBeds(rooms: RoomLike[]): Promise<RoomDTO[]> {
  const beds = await Bed.find({ roomId: { $in: rooms.map((r) => r._id) }, deletedAt: null }).lean();
  const studentIds = beds.flatMap((b) => (b.currentStudentId ? [b.currentStudentId] : []));
  const students = studentIds.length
    ? await Student.find({ _id: { $in: studentIds } }).select('name').lean()
    : [];
  const names = new Map(students.map((s) => [idOf(s._id), s.name]));

  const bedsByRoom = new Map<string, typeof beds>();
  for (const bed of beds) {
    const key = idOf(bed.roomId);
    bedsByRoom.set(key, [...(bedsByRoom.get(key) ?? []), bed]);
  }
  return rooms.map((room) => {
    const roomBeds = (bedsByRoom.get(idOf(room._id)) ?? []).sort((a, b) => compareBedCodes(a.code, b.code));
    return toRoomDTO(
      room,
      roomBeds.map((b) => toBedDTO(b, names)),
    );
  });
}

function bedsPerRoom(type: keyof typeof ROOM_TYPE_CAPACITY, bedCount: number | undefined): number {
  const capacity = ROOM_TYPE_CAPACITY[type];
  if (capacity === null) {
    if (bedCount === undefined) throw badRequest('Give the number of beds for a dormitory');
    return bedCount;
  }
  if (bedCount !== undefined && bedCount !== capacity) {
    throw badRequest(`A ${type} room has ${capacity} bed(s). Use "dormitory" for other sizes.`);
  }
  return capacity;
}

/** Creates rooms on one floor, each with its beds, in a single transaction. */
export async function createRooms(hostel: HostelDoc, input: BulkCreateRoomsInput): Promise<RoomDTO[]> {
  const floor = await Floor.findOne({ _id: input.floorId, hostelId: hostel._id }).lean();
  if (!floor) throw notFound('Floor');
  const bedCount = bedsPerRoom(input.type, input.bedCount);

  const existing = await Room.find({ hostelId: hostel._id, number: { $in: input.numbers } })
    .select('number')
    .lean();
  if (existing.length > 0) {
    const numbers = existing.map((r) => r.number);
    throw conflict(`Room ${numbers.join(', ')} already exists in this hostel`, 'ROOM_EXISTS', { numbers });
  }

  const rooms = await withTransaction(async (session) => {
    const created = await Room.insertMany(
      input.numbers.map((number) => ({
        organizationId: hostel.organizationId,
        hostelId: hostel._id,
        floorId: floor._id,
        number,
        type: input.type,
        ac: input.ac,
        washroom: input.washroom,
        monthlyRent: input.monthlyRent,
        cautionMoney: input.cautionMoney,
        facilities: input.facilities,
      })),
      { session },
    );
    await Bed.insertMany(
      created.flatMap((room) =>
        Array.from({ length: bedCount }, (_, i) => ({
          organizationId: hostel.organizationId,
          hostelId: hostel._id,
          floorId: floor._id,
          roomId: room._id,
          code: bedCodeForIndex(i),
          label: `${hostel.code}-${room.number}-${bedCodeForIndex(i)}`,
        })),
      ),
      { session },
    );
    return created;
  });
  return roomsWithBeds(rooms);
}

export async function updateRoom(hostel: HostelDoc, roomId: string, input: UpdateRoomInput): Promise<RoomDTO> {
  const room = await Room.findOne({ _id: roomId, hostelId: hostel._id });
  if (!room) throw notFound('Room');
  const renamed = input.number !== undefined && input.number !== room.number;
  if (renamed && (await Room.exists({ hostelId: hostel._id, number: input.number }))) {
    throw conflict(`Room ${input.number} already exists in this hostel`, 'ROOM_EXISTS');
  }
  room.set(input);
  await withTransaction(async (session) => {
    await room.save({ session });
    if (renamed) {
      // Bed labels include the room number. Past allocations keep the label they had.
      const beds = await Bed.find({ roomId: room._id }).select('code').session(session).lean();
      if (beds.length > 0) {
        await Bed.bulkWrite(
          beds.map((b) => ({
            updateOne: {
              filter: { _id: b._id },
              update: { $set: { label: `${hostel.code}-${room.number}-${b.code}` } },
            },
          })),
          { session },
        );
      }
    }
  });
  const [dto] = await roomsWithBeds([room]);
  if (!dto) throw notFound('Room');
  return dto;
}

export async function addBed(hostel: HostelDoc, roomId: string) {
  const room = await Room.findOne({ _id: roomId, hostelId: hostel._id }).lean();
  if (!room) throw notFound('Room');
  // Include removed beds so a code is never reused: history refers to beds by code.
  const codes = new Set((await Bed.find({ roomId: room._id }).select('code').lean()).map((b) => b.code));
  let index = 0;
  while (codes.has(bedCodeForIndex(index))) index++;
  const code = bedCodeForIndex(index);
  const bed = await Bed.create({
    organizationId: room.organizationId,
    hostelId: hostel._id,
    floorId: room.floorId,
    roomId: room._id,
    code,
    label: `${hostel.code}-${room.number}-${code}`,
  });
  return toBedDTO(bed);
}

const MANUAL_STATUSES: readonly BedStatus[] = MANUAL_BED_STATUSES;

const bedAssignedError = () =>
  conflict('This bed is assigned to a student. Transfer or check out the student first.', 'BED_ASSIGNED');

export async function updateBed(hostel: HostelDoc, bedId: string, input: UpdateBedInput) {
  const set: Record<string, unknown> = {};
  if (input.status !== undefined) set.status = input.status;
  if (input.rentOverride !== undefined) set.rentOverride = input.rentOverride;
  if (input.note !== undefined) set.note = input.note;

  const filter: Record<string, unknown> = { _id: bedId, hostelId: hostel._id, deletedAt: null };
  // Changing the status is only allowed while no student holds the bed. Checked atomically,
  // so it cannot race with an admission.
  if (input.status !== undefined) filter.status = { $in: MANUAL_STATUSES };

  const bed = await Bed.findOneAndUpdate(filter, { $set: set }, { returnDocument: 'after' }).lean();
  if (!bed) {
    if (await Bed.exists({ _id: bedId, hostelId: hostel._id, deletedAt: null })) throw bedAssignedError();
    throw notFound('Bed');
  }
  return toBedDTO(bed);
}

export async function removeBed(hostel: HostelDoc, bedId: string): Promise<void> {
  const removed = await Bed.findOneAndUpdate(
    { _id: bedId, hostelId: hostel._id, deletedAt: null, status: { $in: MANUAL_STATUSES } },
    { $set: { deletedAt: new Date(), status: 'blocked' } },
  );
  if (removed) return;
  if (await Bed.exists({ _id: bedId, hostelId: hostel._id, deletedAt: null })) throw bedAssignedError();
  throw notFound('Bed');
}
