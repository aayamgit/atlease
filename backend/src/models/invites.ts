import { INVITE_STATUSES } from '@atlease/shared';
import { studentDocumentSchema } from './residents';
import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

const { ObjectId } = Schema.Types;

/**
 * An admission link: the owner keeps a bed for a new tenant, who fills in their own form on the
 * website. Only a hash of the link's secret is stored.
 */
const admissionInviteSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true, index: true },
    hostelId: { type: ObjectId, ref: 'Hostel', required: true, index: true },
    bedId: { type: ObjectId, ref: 'Bed', required: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true },
    /** "YYYY-MM-DD" */
    admissionDate: { type: String, required: true },
    /** "YYYY-MM-DD", when the tenant is expected to leave (older links may lack it). */
    expectedCheckoutDate: { type: String },
    monthlyRent: { type: Number, min: 0 },
    cautionMoney: { type: Number, min: 0 },
    /** One-time extra amount (admission fee), added to the first bill. */
    extraAmount: { type: Number, min: 0, default: 0 },
    /** The tenant already lives here: no payment step, and no automatic reminders at first. */
    formOnly: { type: Boolean, default: false },
    tokenHash: { type: String, required: true, unique: true },
    status: { type: String, enum: INVITE_STATUSES, default: 'pending', required: true },
    expiresAt: { type: Date, required: true },
    /** Who sent it: the admission is made in their name. */
    createdBy: { type: ObjectId, ref: 'User', required: true },
    membershipId: { type: ObjectId, ref: 'Membership', required: true },
    studentId: { type: ObjectId, ref: 'Student' },
    submittedAt: { type: Date },
    /** Uploaded by the tenant with the form; moved to the student on submit. */
    documents: { type: [studentDocumentSchema], default: [] },
  },
  { timestamps: true },
);
admissionInviteSchema.index({ hostelId: 1, status: 1 });
export type AdmissionInviteDoc = HydratedDocument<InferSchemaType<typeof admissionInviteSchema>>;
export const AdmissionInvite = model('AdmissionInvite', admissionInviteSchema);
