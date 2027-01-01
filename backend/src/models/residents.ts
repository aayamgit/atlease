import {
  ALLOCATION_KINDS,
  BILLING_CYCLES,
  BLOOD_GROUPS,
  MANUAL_CHARGE_CATEGORIES,
  FOOD_PREFERENCES,
  GENDERS,
  GUARDIAN_RELATIONS,
  ID_PROOF_TYPES,
  INSTITUTION_TYPES,
  STAY_STATUSES,
  STUDENT_DOCUMENT_KINDS,
  STUDENT_STATUSES,
} from '@atlease/shared';
import { model, Schema, type HydratedDocument, type InferSchemaType, type Types } from 'mongoose';
import { addressSchema } from './property';

const { ObjectId } = Schema.Types;

/* -------------------------------- students -------------------------------- */

const guardianSchema = new Schema(
  {
    name: { type: String, required: true },
    relation: { type: String, enum: GUARDIAN_RELATIONS, required: true },
    phone: { type: String, required: true },
    altPhone: { type: String },
    address: { type: String },
    isEmergencyContact: { type: Boolean, default: false, required: true },
  },
  { _id: false },
);

/** A stored photo or ID paper. The file is in private storage under `key`. */
export const studentDocumentSchema = new Schema(
  {
    kind: { type: String, enum: STUDENT_DOCUMENT_KINDS, required: true },
    key: { type: String, required: true },
    contentType: { type: String, required: true },
    size: { type: Number, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

/**
 * One record per person per organization. A student who leaves and comes back
 * keeps the same record, so the full stay history stays in one place.
 */
const studentSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    /** Current or most recent hostel. */
    hostelId: { type: ObjectId, ref: 'Hostel' },
    userId: { type: ObjectId, ref: 'User' },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true },
    /** Member ID like "ASYN00001", given at the first payment. */
    memberCode: { type: String, default: null },
    email: { type: String, trim: true, lowercase: true },
    dob: { type: String },
    gender: { type: String, enum: GENDERS, required: true },
    bloodGroup: { type: String, enum: BLOOD_GROUPS },
    photoUrl: { type: String },
    permanentAddress: { type: addressSchema },
    idProofType: { type: String, enum: ID_PROOF_TYPES },
    idProofLast4: { type: String },
    /** AES-256-GCM encrypted ID number. Never selected unless asked for. */
    idProofNumberEnc: { type: String, select: false },
    institution: {
      type: { type: String, enum: INSTITUTION_TYPES },
      name: { type: String },
      course: { type: String },
      year: { type: String },
      studentId: { type: String },
      address: { type: String },
      contactPhone: { type: String },
    },
    guardians: { type: [guardianSchema], default: [] },
    /** Photos and ID papers, in private storage. */
    documents: { type: [studentDocumentSchema], default: [] },
    foodPreference: { type: String, enum: FOOD_PREFERENCES },
    medicalNotes: { type: String },
    status: { type: String, enum: STUDENT_STATUSES, default: 'lead', required: true },
    /** A payment link the owner made by hand in Cashfree for this tenant; their payment page shows it as it is. */
    payUrl: { type: String, trim: true, match: /^https:\/\/payments\.cashfree\.com\/links\?code=[\w-]+$/ },
    currentStayId: { type: ObjectId, ref: 'Stay', default: null },
    currentBedId: { type: ObjectId, ref: 'Bed', default: null },
    /** No automatic rent reminders until the hostel sends this tenant the first one by hand. */
    autoRemindersPaused: { type: Boolean, default: false },
  },
  { timestamps: true },
);
studentSchema.index({ organizationId: 1, phone: 1 }, { unique: true });
studentSchema.index({ organizationId: 1, hostelId: 1, status: 1 });
studentSchema.index(
  { organizationId: 1, memberCode: 1 },
  { unique: true, partialFilterExpression: { memberCode: { $type: 'string' } } },
);
export type StudentRecord = InferSchemaType<typeof studentSchema> & { _id: Types.ObjectId };
export type StudentDoc = HydratedDocument<InferSchemaType<typeof studentSchema>>;
export const Student = model('Student', studentSchema);

/* ---------------------------------- stays --------------------------------- */

/** One admission: from joining to checkout, with the agreed rent. */
const staySchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    hostelId: { type: ObjectId, ref: 'Hostel', required: true },
    studentId: { type: ObjectId, ref: 'Student', required: true, index: true },
    admissionDate: { type: String, required: true },
    expectedCheckoutDate: { type: String },
    actualCheckoutDate: { type: String },
    /** Agreed rent per month, in paise. */
    monthlyRent: { type: Number, required: true, min: 0 },
    cautionMoney: { type: Number, default: 0, required: true, min: 0 },
    status: { type: String, enum: STAY_STATUSES, required: true },
    notes: { type: String },
    checkoutReason: { type: String },
    createdBy: { type: ObjectId, ref: 'User' },
    billingCycle: { type: String, enum: BILLING_CYCLES, default: 'monthly', required: true },
    /** First day of the next period to bill ("YYYY-MM-01"). */
    nextBillingFrom: { type: String },
    /** Billed every month with the rent, e.g. mess fee. Paise per month. */
    recurringCharges: {
      type: [
        new Schema(
          {
            category: { type: String, enum: MANUAL_CHARGE_CATEGORIES, required: true },
            description: { type: String, required: true },
            amount: { type: Number, required: true, min: 1 },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
  },
  { timestamps: true },
);
staySchema.index({ hostelId: 1, status: 1 });
staySchema.index({ status: 1, nextBillingFrom: 1 });
staySchema.index({ organizationId: 1, admissionDate: 1 });
export type StayRecord = InferSchemaType<typeof staySchema> & { _id: Types.ObjectId };
export type StayDoc = HydratedDocument<InferSchemaType<typeof staySchema>>;
export const Stay = model('Stay', staySchema);

/* ----------------------------- bed allocations ---------------------------- */

/** Which bed a student held, and when. `to` is null while the allocation is current. */
const bedAllocationSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    hostelId: { type: ObjectId, ref: 'Hostel', required: true },
    studentId: { type: ObjectId, ref: 'Student', required: true },
    stayId: { type: ObjectId, ref: 'Stay', required: true },
    bedId: { type: ObjectId, ref: 'Bed', required: true },
    roomId: { type: ObjectId, ref: 'Room', required: true },
    bedLabel: { type: String, required: true },
    from: { type: String, required: true },
    to: { type: String, default: null },
    kind: { type: String, enum: ALLOCATION_KINDS, required: true },
    reason: { type: String },
    createdBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
bedAllocationSchema.index({ studentId: 1, from: 1 });
bedAllocationSchema.index({ bedId: 1, from: -1 });
export type AllocationRecord = InferSchemaType<typeof bedAllocationSchema> & { _id: Types.ObjectId };
export const BedAllocation = model('BedAllocation', bedAllocationSchema);
