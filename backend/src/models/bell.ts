import { BELL_KINDS, BELL_REPLIES } from '@atlease/shared';
import { model, Schema } from 'mongoose';

const { ObjectId } = Schema.Types;

const bellRecipientSchema = new Schema(
  {
    studentId: { type: ObjectId, ref: 'Student', required: true },
    /** The tenant's login; none when they have not set up the app. */
    userId: { type: ObjectId, ref: 'User' },
    name: { type: String, required: true },
    bedLabel: { type: String },
    /** At least one of their phones took the ring. */
    rang: { type: Boolean, default: false },
    reply: { type: String, enum: BELL_REPLIES },
    repliedAt: { type: Date },
  },
  { _id: false },
);

/** Hostel Bell: one ring from the office to some or all tenants of a hostel, with their answers. */
const bellCallSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    hostelId: { type: ObjectId, ref: 'Hostel', required: true },
    fromUserId: { type: ObjectId, ref: 'User', required: true },
    fromName: { type: String, required: true },
    kind: { type: String, enum: BELL_KINDS, required: true },
    message: { type: String },
    recipients: { type: [bellRecipientSchema], default: [] },
  },
  { timestamps: true },
);
bellCallSchema.index({ organizationId: 1, hostelId: 1, createdAt: -1 });
bellCallSchema.index({ 'recipients.studentId': 1, createdAt: -1 });
// Rings are for the moment: they go after 30 days.
bellCallSchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 86_400 });
export const BellCall = model('BellCall', bellCallSchema);
