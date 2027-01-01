import {
  BED_STATUSES,
  HOSTEL_CATEGORIES,
  HOSTEL_PHOTO_CATEGORIES,
  HOSTEL_STATUSES,
  LATE_FEE_MODES,
  ROOM_STATUSES,
  ROOM_TYPES,
  UNIT_TYPES,
  WASHROOM_TYPES,
} from '@atlease/shared';
import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

const { ObjectId } = Schema.Types;

export const addressSchema = new Schema(
  {
    line1: { type: String, required: true },
    line2: { type: String },
    district: { type: String },
    city: { type: String, required: true },
    state: { type: String, required: true },
    pincode: { type: String, required: true },
  },
  { _id: false },
);

/* --------------------------------- hostels -------------------------------- */

const hostelSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true, index: true },
    name: { type: String, required: true, trim: true },
    /** Short code used in bed labels, unique inside the organization, e.g. "SUN". */
    code: { type: String, required: true, uppercase: true, trim: true },
    unitType: { type: String, enum: UNIT_TYPES, default: 'hostel', required: true },
    category: { type: String, enum: HOSTEL_CATEGORIES, required: true },
    status: { type: String, enum: HOSTEL_STATUSES, default: 'active', required: true },
    /** Optional: owners may add it after creating the hostel. */
    address: { type: addressSchema },
    /** Main number: the first of contactPhones. Kept for older clients. */
    contactPhone: { type: String },
    contactPhones: { type: [String], default: undefined },
    email: { type: String, trim: true, lowercase: true },
    website: { type: String, trim: true },
    /** Tenants can pay straight to this UPI ID; the owner approves each payment. Set by the super admin. */
    upi: {
      vpa: { type: String, trim: true },
      payeeName: { type: String, trim: true },
      qr: { type: String, trim: true },
      phone: { type: String, trim: true },
      enabled: { type: Boolean },
    },
    /** What the owner told us the place has. Real rooms and beds are added separately. */
    totalRooms: { type: Number },
    totalBeds: { type: Number },
    /** Serves food: the mess (menu, meals) is on. Places made before this question default to yes. */
    messEnabled: { type: Boolean, default: true },
    photos: [
      new Schema(
        {
          key: { type: String, required: true },
          category: { type: String, enum: HOSTEL_PHOTO_CATEGORIES, default: 'exterior', required: true },
          contentType: { type: String, required: true },
          size: { type: Number, required: true },
          uploadedBy: { type: ObjectId, ref: 'User' },
        },
        { timestamps: { createdAt: true, updatedAt: false } },
      ),
    ],
    rules: {
      checkInTime: { type: String },
      checkOutTime: { type: String },
      feeDueDay: { type: Number, default: 5 },
      gracePeriodDays: { type: Number, default: 5 },
      prorateFirstMonth: { type: Boolean, default: true },
      lateFee: {
        mode: { type: String, enum: LATE_FEE_MODES, default: 'none' },
        amount: { type: Number, default: 0 },
      },
    },
  },
  { timestamps: true },
);
hostelSchema.index({ organizationId: 1, code: 1 }, { unique: true });
export type HostelDoc = HydratedDocument<InferSchemaType<typeof hostelSchema>>;
export const Hostel = model('Hostel', hostelSchema);

/* --------------------------------- floors --------------------------------- */

const floorSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    hostelId: { type: ObjectId, ref: 'Hostel', required: true, index: true },
    name: { type: String, required: true, trim: true },
    level: { type: Number, required: true },
    /** Building, block or wing name, when the hostel has more than one. */
    block: { type: String, trim: true },
  },
  { timestamps: true },
);
floorSchema.index({ hostelId: 1, block: 1, name: 1 }, { unique: true });
export type FloorDoc = HydratedDocument<InferSchemaType<typeof floorSchema>>;
export const Floor = model('Floor', floorSchema);

/* ---------------------------------- rooms --------------------------------- */

const roomSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    hostelId: { type: ObjectId, ref: 'Hostel', required: true },
    floorId: { type: ObjectId, ref: 'Floor', required: true, index: true },
    number: { type: String, required: true, trim: true },
    type: { type: String, enum: ROOM_TYPES, required: true },
    ac: { type: Boolean, default: false, required: true },
    washroom: { type: String, enum: WASHROOM_TYPES, default: 'common', required: true },
    /** Rent per bed per month, in paise. */
    monthlyRent: { type: Number, required: true, min: 0 },
    cautionMoney: { type: Number, default: 0, required: true, min: 0 },
    facilities: { type: [String], default: [] },
    status: { type: String, enum: ROOM_STATUSES, default: 'active', required: true },
  },
  { timestamps: true },
);
roomSchema.index({ hostelId: 1, number: 1 }, { unique: true });
export type RoomDoc = HydratedDocument<InferSchemaType<typeof roomSchema>>;
export const Room = model('Room', roomSchema);

/* ---------------------------------- beds ---------------------------------- */

const bedSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    hostelId: { type: ObjectId, ref: 'Hostel', required: true },
    floorId: { type: ObjectId, ref: 'Floor', required: true },
    roomId: { type: ObjectId, ref: 'Room', required: true },
    /** Letter inside the room: "A", "B", ... */
    code: { type: String, required: true },
    /** Unique human label, e.g. "SUN-205-B". */
    label: { type: String, required: true },
    status: { type: String, enum: BED_STATUSES, default: 'available', required: true },
    rentOverride: { type: Number, default: null, min: 0 },
    note: { type: String },
    currentStudentId: { type: ObjectId, ref: 'Student', default: null },
    currentStayId: { type: ObjectId, ref: 'Stay', default: null },
    /** Reserved for an admission link: the tenant it was sent to fills in their form. */
    heldForInviteId: { type: ObjectId, ref: 'AdmissionInvite', default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
bedSchema.index({ roomId: 1, code: 1 }, { unique: true });
bedSchema.index({ hostelId: 1, status: 1 });
bedSchema.index({ organizationId: 1, status: 1 });
export type BedDoc = HydratedDocument<InferSchemaType<typeof bedSchema>>;
export const Bed = model('Bed', bedSchema);
