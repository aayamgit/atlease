import { z } from 'zod';
import {
  HOSTEL_CATEGORIES,
  HOSTEL_PHOTO_CATEGORIES,
  HOSTEL_STATUSES,
  LATE_FEE_MODES,
  MANUAL_BED_STATUSES,
  ROOM_STATUSES,
  ROOM_TYPES,
  UNIT_TYPES,
  WASHROOM_TYPES,
} from '../constants';
import { addressSchema, contactPhonesSchema, emailSchema, objectIdSchema, paiseSchema, phoneSchema, websiteSchema } from './common';

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour HH:mm');

export const hostelRulesSchema = z.object({
  checkInTime: timeSchema.optional(),
  checkOutTime: timeSchema.optional(),
  /** Day of the month rent falls due. Capped at 28 so it exists in every month. */
  feeDueDay: z.number().int().min(1).max(28).default(5),
  gracePeriodDays: z.number().int().min(0).max(30).default(5),
  /** Charge only the remaining days of the joining month (true) or the full month (false). */
  prorateFirstMonth: z.boolean().default(true),
  lateFee: z
    .object({
      mode: z.enum(LATE_FEE_MODES).default('none'),
      amount: paiseSchema.default(0),
    })
    .prefault({}),
});

export const hostelCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{2,10}$/, 'Code must be 2-10 letters or numbers');

/** Rooms and beds the owner says the place has. The real rooms and beds are added later, with numbers and rent. */
export const declaredRoomsSchema = z
  .number({ message: 'Enter the number of rooms' })
  .int('Enter a whole number')
  .min(1, 'At least 1 room')
  .max(5000, 'That is too many rooms');
export const declaredBedsSchema = z
  .number({ message: 'Enter the total number of beds' })
  .int('Enter a whole number')
  .min(1, 'At least 1 bed')
  .max(20000, 'That is too many beds');

const capacityMakesSense = (v: { totalRooms?: number | undefined; totalBeds?: number | undefined }) =>
  v.totalRooms === undefined || v.totalBeds === undefined || v.totalBeds >= v.totalRooms;
const capacityMessage = { message: 'Total beds cannot be fewer than rooms', path: ['totalBeds'] };

export const createHostelSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    /** Left out: made from the name, e.g. "Sunrise Boys Hostel" -> "SUN". */
    code: hostelCodeSchema.optional(),
    unitType: z.enum(UNIT_TYPES).default('hostel'),
    category: z.enum(HOSTEL_CATEGORIES),
    /** Can be added later. */
    address: addressSchema.optional(),
    contactPhone: phoneSchema.optional(),
    /** Up to three numbers; the first is the main one. */
    contactPhones: contactPhonesSchema.optional(),
    email: emailSchema.optional(),
    website: websiteSchema.optional(),
    totalRooms: declaredRoomsSchema.optional(),
    totalBeds: declaredBedsSchema.optional(),
    /** Whether the place serves food: turns the mess (menu, meals) on for it. */
    messEnabled: z.boolean().optional(),
    rules: hostelRulesSchema.prefault({}),
  })
  .refine(capacityMakesSense, capacityMessage);
export type CreateHostelInput = z.infer<typeof createHostelSchema>;

/** The hostel an owner adds while signing up. The short code is made from the name. */
export const signupHostelSchema = z
  .object({
    name: z.string().trim().min(2, 'Hostel name is too short').max(120),
    unitType: z.enum(UNIT_TYPES, { message: 'Choose Hostel, PG or Other' }),
    category: z.enum(HOSTEL_CATEGORIES, { message: 'Choose Boys, Girls or Co-ed' }),
    /** Can be added later. */
    address: addressSchema.optional(),
    contactPhone: phoneSchema.optional(),
    /** Up to three numbers; the first is the main one. */
    contactPhones: contactPhonesSchema.optional(),
    email: emailSchema.optional(),
    website: websiteSchema.optional(),
    totalRooms: declaredRoomsSchema,
    totalBeds: declaredBedsSchema,
    /** Whether the place serves food: turns the mess (menu, meals) on for it. */
    messEnabled: z.boolean().optional(),
  })
  .refine(capacityMakesSense, capacityMessage);
export type SignupHostelInput = z.infer<typeof signupHostelSchema>;

export const photoUploadQuerySchema = z.object({
  category: z.enum(HOSTEL_PHOTO_CATEGORIES, { message: 'Say which part of the hostel the photo shows' }),
});

/** Same fields as the rules above but without defaults, so a partial update never resets anything. */
export const updateHostelRulesSchema = z.object({
  checkInTime: timeSchema.optional(),
  checkOutTime: timeSchema.optional(),
  feeDueDay: z.number().int().min(1).max(28).optional(),
  gracePeriodDays: z.number().int().min(0).max(30).optional(),
  prorateFirstMonth: z.boolean().optional(),
  lateFee: z
    .object({
      mode: z.enum(LATE_FEE_MODES).optional(),
      amount: paiseSchema.optional(),
    })
    .optional(),
});

export const updateHostelSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  messEnabled: z.boolean().optional(),
  unitType: z.enum(UNIT_TYPES).optional(),
  category: z.enum(HOSTEL_CATEGORIES).optional(),
  totalRooms: declaredRoomsSchema.optional(),
  totalBeds: declaredBedsSchema.optional(),
  address: addressSchema.optional(),
  contactPhone: phoneSchema.optional(),
  contactPhones: contactPhonesSchema.optional(),
  email: emailSchema.optional(),
  website: websiteSchema.optional(),
  rules: updateHostelRulesSchema.optional(),
  status: z.enum(HOSTEL_STATUSES).optional(),
});
export type UpdateHostelInput = z.infer<typeof updateHostelSchema>;

export const createFloorSchema = z.object({
  name: z.string().trim().min(1).max(40),
  level: z.number().int().min(-5).max(200),
  block: z.string().trim().min(1).max(40).optional(),
});
export type CreateFloorInput = z.infer<typeof createFloorSchema>;

export const updateFloorSchema = createFloorSchema.partial();

export const roomNumberSchema = z.string().trim().min(1).max(20);

const roomTemplate = {
  type: z.enum(ROOM_TYPES),
  /** Required for dormitories; other types get their fixed size. */
  bedCount: z.number().int().min(1).max(30).optional(),
  ac: z.boolean().default(false),
  washroom: z.enum(WASHROOM_TYPES).default('common'),
  /** Rent per bed per month, in paise. */
  monthlyRent: paiseSchema,
  cautionMoney: paiseSchema.default(0),
  facilities: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
};

const dormitoryNeedsBedCount = (v: { type: string; bedCount?: number | undefined }) =>
  v.type !== 'dormitory' || (v.bedCount !== undefined && v.bedCount >= 2);
const dormitoryMessage = { message: 'Give the number of beds (2 or more) for a dormitory', path: ['bedCount'] };

export const createRoomSchema = z
  .object({ floorId: objectIdSchema, number: roomNumberSchema, ...roomTemplate })
  .refine(dormitoryNeedsBedCount, dormitoryMessage);
export type CreateRoomInput = z.infer<typeof createRoomSchema>;

export const bulkCreateRoomsSchema = z
  .object({
    floorId: objectIdSchema,
    numbers: z
      .array(roomNumberSchema)
      .min(1)
      .max(200)
      .refine((list) => new Set(list).size === list.length, 'Room numbers must be unique'),
    ...roomTemplate,
  })
  .refine(dormitoryNeedsBedCount, dormitoryMessage);
export type BulkCreateRoomsInput = z.infer<typeof bulkCreateRoomsSchema>;

export const updateRoomSchema = z.object({
  number: roomNumberSchema.optional(),
  type: z.enum(ROOM_TYPES).optional(),
  ac: z.boolean().optional(),
  washroom: z.enum(WASHROOM_TYPES).optional(),
  monthlyRent: paiseSchema.optional(),
  cautionMoney: paiseSchema.optional(),
  facilities: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
  status: z.enum(ROOM_STATUSES).optional(),
});
export type UpdateRoomInput = z.infer<typeof updateRoomSchema>;

export const roomListQuerySchema = z.object({
  floorId: objectIdSchema.optional(),
});

export const updateBedSchema = z.object({
  status: z.enum(MANUAL_BED_STATUSES).optional(),
  /** Per-bed rent that overrides the room rent; null clears it. */
  rentOverride: paiseSchema.nullable().optional(),
  note: z.string().trim().max(200).optional(),
});
export type UpdateBedInput = z.infer<typeof updateBedSchema>;

export const dashboardQuerySchema = z.object({
  hostelId: objectIdSchema.optional(),
});
