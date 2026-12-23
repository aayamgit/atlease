import type {
  BedCountsDTO,
  BedDTO,
  BedStatus,
  FloorDTO,
  HostelCategory,
  HostelDTO,
  HostelPhotoCategory,
  HostelStatus,
  LateFeeMode,
  RoomDTO,
  RoomStatus,
  RoomType,
  UnitType,
  WashroomType,
} from '@atlease/shared';
import type { Types } from 'mongoose';
import { idOf } from '../../lib/ids';

/** Structural shapes that both hydrated documents and `.lean()` results satisfy. */
type Maybe<T> = T | null | undefined;

export interface HostelLike {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  name: string;
  code: string;
  unitType?: Maybe<UnitType>;
  category: HostelCategory;
  status: HostelStatus;
  address?: Maybe<{ line1: string; line2?: Maybe<string>; district?: Maybe<string>; city: string; state: string; pincode: string }>;
  contactPhone?: Maybe<string>;
  contactPhones?: Maybe<readonly string[]>;
  email?: Maybe<string>;
  website?: Maybe<string>;
  totalRooms?: Maybe<number>;
  totalBeds?: Maybe<number>;
  messEnabled?: Maybe<boolean>;
  photos?: Maybe<ReadonlyArray<{ _id: Types.ObjectId; category?: Maybe<HostelPhotoCategory> }>>;
  rules?: Maybe<{
    checkInTime?: Maybe<string>;
    checkOutTime?: Maybe<string>;
    feeDueDay?: Maybe<number>;
    gracePeriodDays?: Maybe<number>;
    prorateFirstMonth?: Maybe<boolean>;
    lateFee?: Maybe<{ mode?: Maybe<LateFeeMode>; amount?: Maybe<number> }>;
  }>;
  createdAt: Date;
}

export interface FloorLike {
  _id: Types.ObjectId;
  hostelId: Types.ObjectId;
  name: string;
  level: number;
  block?: Maybe<string>;
}

export interface RoomLike {
  _id: Types.ObjectId;
  hostelId: Types.ObjectId;
  floorId: Types.ObjectId;
  number: string;
  type: RoomType;
  ac: boolean;
  washroom: WashroomType;
  monthlyRent: number;
  cautionMoney: number;
  facilities: string[];
  status: RoomStatus;
}

export interface BedLike {
  _id: Types.ObjectId;
  roomId: Types.ObjectId;
  code: string;
  label: string;
  status: BedStatus;
  rentOverride?: Maybe<number>;
  note?: Maybe<string>;
  currentStudentId?: Maybe<Types.ObjectId>;
  heldForInviteId?: Types.ObjectId | null | undefined;
}

export function toHostelDTO(h: HostelLike): HostelDTO {
  const id = idOf(h._id);
  return {
    id,
    organizationId: idOf(h.organizationId),
    name: h.name,
    code: h.code,
    unitType: h.unitType ?? 'hostel',
    category: h.category,
    totalRooms: h.totalRooms ?? null,
    totalBeds: h.totalBeds ?? null,
    messEnabled: h.messEnabled ?? true,
    photos: (h.photos ?? []).map((p) => ({
      id: idOf(p._id),
      category: p.category ?? 'exterior',
      path: `/v1/hostels/${id}/photos/${idOf(p._id)}`,
    })),
    status: h.status,
    address: h.address
      ? {
          line1: h.address.line1,
          line2: h.address.line2 ?? null,
          district: h.address.district ?? null,
          city: h.address.city,
          state: h.address.state,
          pincode: h.address.pincode,
        }
      : null,
    contactPhone: h.contactPhone ?? h.contactPhones?.[0] ?? null,
    contactPhones: h.contactPhones?.length ? [...h.contactPhones] : h.contactPhone ? [h.contactPhone] : [],
    email: h.email ?? null,
    website: h.website ?? null,
    rules: {
      checkInTime: h.rules?.checkInTime ?? null,
      checkOutTime: h.rules?.checkOutTime ?? null,
      feeDueDay: h.rules?.feeDueDay ?? 5,
      gracePeriodDays: h.rules?.gracePeriodDays ?? 5,
      prorateFirstMonth: h.rules?.prorateFirstMonth ?? true,
      lateFee: { mode: h.rules?.lateFee?.mode ?? 'none', amount: h.rules?.lateFee?.amount ?? 0 },
    },
    createdAt: h.createdAt.toISOString(),
  };
}

export function toFloorDTO(f: FloorLike, roomCount: number): FloorDTO {
  return {
    id: idOf(f._id),
    hostelId: idOf(f.hostelId),
    name: f.name,
    level: f.level,
    block: f.block ?? null,
    roomCount,
  };
}

export function toBedDTO(b: BedLike, studentNames: ReadonlyMap<string, string> = new Map()): BedDTO {
  const studentId = b.currentStudentId ? idOf(b.currentStudentId) : null;
  return {
    id: idOf(b._id),
    roomId: idOf(b.roomId),
    code: b.code,
    label: b.label,
    status: b.status,
    rentOverride: b.rentOverride ?? null,
    note: b.note ?? null,
    student: studentId ? { id: studentId, name: studentNames.get(studentId) ?? 'Student' } : null,
    heldForLink: Boolean(b.heldForInviteId),
  };
}

export function toRoomDTO(r: RoomLike, beds: BedDTO[]): RoomDTO {
  return {
    id: idOf(r._id),
    hostelId: idOf(r.hostelId),
    floorId: idOf(r.floorId),
    number: r.number,
    type: r.type,
    ac: r.ac,
    washroom: r.washroom,
    monthlyRent: r.monthlyRent,
    cautionMoney: r.cautionMoney,
    facilities: [...r.facilities],
    status: r.status,
    beds,
  };
}

export function emptyBedCounts(): BedCountsDTO {
  return { total: 0, available: 0, occupied: 0, reserved: 0, maintenance: 0, blocked: 0, notice: 0 };
}

/** Share of usable beds (not under maintenance or blocked) that are occupied, one decimal. */
export function occupancyPct(c: BedCountsDTO): number {
  const usable = c.total - c.maintenance - c.blocked;
  return usable > 0 ? Math.round(((c.occupied + c.notice) / usable) * 1000) / 10 : 0;
}

/** "A" < "B" < ... < "Z" < "AA" */
export const compareBedCodes = (a: string, b: string) => a.length - b.length || a.localeCompare(b);
