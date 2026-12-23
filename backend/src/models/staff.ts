import { EXPENSE_CATEGORIES, EXPENSE_PAY_MODES, GENDERS, STAFF_DOCUMENT_KINDS } from '@atlease/shared';
import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

const { ObjectId } = Schema.Types;

/* ------------------------------ staff profiles ----------------------------- */

const staffDocumentSchema = new Schema(
  {
    kind: { type: String, enum: STAFF_DOCUMENT_KINDS, required: true },
    key: { type: String, required: true },
    contentType: { type: String, required: true },
    size: { type: Number, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

/** Personal details and pay of a staff member, kept by the business (one per membership). */
const staffProfileSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true, index: true },
    membershipId: { type: ObjectId, ref: 'Membership', required: true, unique: true },
    userId: { type: ObjectId, ref: 'User', required: true },
    designation: { type: String, trim: true },
    gender: { type: String, enum: GENDERS },
    /** "YYYY-MM-DD" */
    dob: { type: String },
    /** Permanent (home) address. */
    address: { type: String, trim: true },
    localAddress: { type: String, trim: true },
    emergencyPhone: { type: String },
    /** Paise per month. */
    monthlySalary: { type: Number, default: 0, min: 0, required: true },
    joiningDate: { type: String },
    documents: { type: [staffDocumentSchema], default: [] },
  },
  { timestamps: true },
);
export type StaffProfileDoc = HydratedDocument<InferSchemaType<typeof staffProfileSchema>>;
export const StaffProfile = model('StaffProfile', staffProfileSchema);

/* --------------------------------- expenses -------------------------------- */

/**
 * Money paid out. Salary and salary advances name the staff member; together they count towards
 * that member's salary for the month.
 */
const expenseSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    hostelId: { type: ObjectId, ref: 'Hostel' },
    category: { type: String, enum: EXPENSE_CATEGORIES, required: true },
    /** Paise. */
    amount: { type: Number, required: true, min: 1 },
    /** "YYYY-MM-DD" */
    date: { type: String, required: true },
    /** "YYYY-MM", from `date`. */
    month: { type: String, required: true },
    staffMembershipId: { type: ObjectId, ref: 'Membership' },
    /** Who was paid, for anything other than salary (shop, vendor, utility). */
    party: { type: String, trim: true },
    payMode: { type: String, enum: EXPENSE_PAY_MODES },
    note: { type: String, trim: true },
    createdBy: { type: ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);
expenseSchema.index({ organizationId: 1, month: 1 });
expenseSchema.index({ organizationId: 1, staffMembershipId: 1, month: 1 });
export type ExpenseDoc = HydratedDocument<InferSchemaType<typeof expenseSchema>>;
export const Expense = model('Expense', expenseSchema);
