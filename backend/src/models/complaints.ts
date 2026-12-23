import { COMPLAINT_CATEGORIES, COMPLAINT_STATUSES } from '@atlease/shared';
import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

const { ObjectId } = Schema.Types;

const complaintMessageSchema = new Schema(
  {
    authorUserId: { type: ObjectId, ref: 'User', required: true },
    from: { type: String, enum: ['tenant', 'staff'], required: true },
    text: { type: String, required: true, trim: true },
    at: { type: Date, required: true },
  },
  { _id: true },
);

/** A tenant's complaint to the owner or a staff member, with the conversation that follows. */
const complaintSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    hostelId: { type: ObjectId, ref: 'Hostel', required: true },
    studentId: { type: ObjectId, ref: 'Student', required: true },
    /** The tenant's login, for notifications. */
    studentUserId: { type: ObjectId, ref: 'User', required: true },
    /** The owner's or staff member's membership the tenant chose. */
    assigneeMembershipId: { type: ObjectId, ref: 'Membership', required: true },
    category: { type: String, enum: COMPLAINT_CATEGORIES, required: true },
    status: { type: String, enum: COMPLAINT_STATUSES, default: 'open', required: true },
    messages: { type: [complaintMessageSchema], default: [] },
    lastMessageAt: { type: Date, required: true },
    resolvedAt: { type: Date },
  },
  { timestamps: true },
);
complaintSchema.index({ organizationId: 1, assigneeMembershipId: 1, lastMessageAt: -1 });
complaintSchema.index({ organizationId: 1, hostelId: 1, lastMessageAt: -1 });
complaintSchema.index({ studentId: 1, lastMessageAt: -1 });
export type ComplaintDoc = HydratedDocument<InferSchemaType<typeof complaintSchema>>;
export const Complaint = model('Complaint', complaintSchema);

/** One notification for one person: listed in the app, and pushed when their phone is set up. */
const notificationSchema = new Schema(
  {
    userId: { type: ObjectId, ref: 'User', required: true },
    organizationId: { type: ObjectId, ref: 'Organization' },
    title: { type: String, required: true },
    body: { type: String, required: true },
    kind: { type: String, required: true },
    data: { type: Map, of: String, default: {} },
    readAt: { type: Date, default: null },
  },
  { timestamps: true },
);
notificationSchema.index({ userId: 1, createdAt: -1 });
// Old notifications go after six months.
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 86_400 });
export const Notification = model('Notification', notificationSchema);
