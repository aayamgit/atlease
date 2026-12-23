import { model, Schema } from 'mongoose';

const { ObjectId } = Schema.Types;

/**
 * A link a tenant opens from a rent reminder to pay their dues (cash or online). Only the token's
 * hash is kept. Acts on behalf of the member who sent it.
 */
const paymentLinkSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    hostelId: { type: ObjectId, ref: 'Hostel', required: true },
    studentId: { type: ObjectId, ref: 'Student', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    membershipId: { type: ObjectId, ref: 'Membership', required: true },
    createdBy: { type: ObjectId, ref: 'User', required: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);
// Expired links are removed by MongoDB.
paymentLinkSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const PaymentLink = model('PaymentLink', paymentLinkSchema);

/** One rent reminder to one tenant: when, how, and whether the automatic run already sent it. */
const reminderLogSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    studentId: { type: ObjectId, ref: 'Student', required: true },
    /** "YYYY-MM-DD", India time. */
    date: { type: String, required: true },
    auto: { type: Boolean, required: true },
    amount: { type: Number, required: true },
    sms: { type: String, enum: ['sent', 'failed', 'skipped'], required: true },
    whatsapp: { type: String, enum: ['sent', 'failed', 'skipped'], default: 'skipped' },
    push: { type: Number, default: 0 },
    sentBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
// The automatic run reaches each tenant at most once a day, however many servers run it.
reminderLogSchema.index({ studentId: 1, date: 1 }, { unique: true, partialFilterExpression: { auto: true }, name: 'one_auto_reminder_per_day' });
reminderLogSchema.index({ organizationId: 1, createdAt: -1 });
export const ReminderLog = model('ReminderLog', reminderLogSchema);
