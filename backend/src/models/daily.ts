import { MEALS, MOVEMENT_TYPES, NIGHT_STATUSES } from '@atlease/shared';
import { model, Schema, type InferSchemaType } from 'mongoose';

const { ObjectId } = Schema.Types;

/** A hostel's weekly menu: days.mon.breakfast = "Poha, tea", ... Repeats every week. */
const messMenuSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    hostelId: { type: ObjectId, ref: 'Hostel', required: true, unique: true },
    days: { type: Schema.Types.Mixed, default: {} },
    updatedBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true, minimize: false },
);
export const MessMenu = model('MessMenu', messMenuSchema);

/** Who ate one meal on one day. */
const mealAttendanceSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    hostelId: { type: ObjectId, ref: 'Hostel', required: true },
    /** "YYYY-MM-DD" */
    date: { type: String, required: true },
    meal: { type: String, enum: MEALS, required: true },
    studentIds: { type: [ObjectId], default: [] },
    updatedBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
mealAttendanceSchema.index({ hostelId: 1, date: 1, meal: 1 }, { unique: true });
export const MealAttendance = model('MealAttendance', mealAttendanceSchema);

/** A tenant going out of or coming back into the hostel. */
const movementSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    hostelId: { type: ObjectId, ref: 'Hostel', required: true },
    studentId: { type: ObjectId, ref: 'Student', required: true },
    type: { type: String, enum: MOVEMENT_TYPES, required: true },
    at: { type: Date, required: true },
    /** "YYYY-MM-DD" in India time, for daily lists. */
    date: { type: String, required: true },
    note: { type: String, trim: true },
    recordedBy: { type: ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);
movementSchema.index({ hostelId: 1, date: 1, at: -1 });
movementSchema.index({ studentId: 1, at: -1 });
export type MovementRecord = InferSchemaType<typeof movementSchema>;
export const Movement = model('Movement', movementSchema);

/** Night roll call for one hostel and date. */
const nightAttendanceSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    hostelId: { type: ObjectId, ref: 'Hostel', required: true },
    date: { type: String, required: true },
    records: [
      new Schema(
        {
          studentId: { type: ObjectId, ref: 'Student', required: true },
          status: { type: String, enum: NIGHT_STATUSES, required: true },
        },
        { _id: false },
      ),
    ],
    updatedBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
nightAttendanceSchema.index({ hostelId: 1, date: 1 }, { unique: true });
export const NightAttendance = model('NightAttendance', nightAttendanceSchema);
