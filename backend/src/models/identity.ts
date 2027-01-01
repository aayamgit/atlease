import { DEVICE_PLATFORMS, HOSTEL_ACCESS, MEMBERSHIP_STATUSES, ORG_STATUSES, ROLES, SIGNUP_ACCOUNT_TYPES } from '@atlease/shared';
import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

const { ObjectId } = Schema.Types;

/* ---------------------------------- users --------------------------------- */

/** A person, identified by phone number. Their roles live in memberships. */
const userSchema = new Schema(
  {
    phone: { type: String, required: true, unique: true },
    name: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true },
    status: { type: String, enum: ['active', 'disabled'], default: 'active', required: true },
    lastLoginAt: { type: Date },
    lastMembershipId: { type: ObjectId, ref: 'Membership' },
    /** scrypt hash, set by the user after proving the number with an OTP. Never selected by default. */
    passwordHash: { type: String, select: false },
    passwordSetAt: { type: Date },
    failedLoginAttempts: { type: Number, default: 0 },
    /** Too many wrong passwords: password login is refused until then. */
    lockedUntil: { type: Date },
    /** Who they said they are when they signed up. Access still comes only from memberships. */
    signupAs: { type: String, enum: SIGNUP_ACCOUNT_TYPES },
    /** They deleted their account in the app. An owner's can still be brought back (see Organization). */
    deletedAt: { type: Date },
  },
  { timestamps: true },
);
export type UserDoc = HydratedDocument<InferSchemaType<typeof userSchema>>;
export const User = model('User', userSchema);

/* ------------------------------ organizations ----------------------------- */

/** A hostel business (tenant). One owner, any number of hostels. */
const organizationSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    ownerUserId: { type: ObjectId, ref: 'User', required: true, index: true },
    status: { type: String, enum: ORG_STATUSES, default: 'trial', required: true, index: true },
    plan: { type: String, default: 'trial', required: true },
    trialEndsAt: { type: Date },
    email: { type: String },
    city: { type: String },
    /** The owner deleted the account: closed at once, data removed by the platform team within 30 days. */
    deletionRequestedAt: { type: Date },
    /** Internal notes written by the platform team. */
    notes: { type: String },
    /** Its own website's address: <siteSlug>.atlease.co.in. Given automatically. */
    siteSlug: { type: String, lowercase: true, trim: true },
    /** Cashfree approved that website for this business, so tenants pay there. */
    payOnSite: { type: Boolean, default: false },
  },
  { timestamps: true },
);
organizationSchema.index({ siteSlug: 1 }, { unique: true, partialFilterExpression: { siteSlug: { $type: 'string' } } });
export type OrganizationDoc = HydratedDocument<InferSchemaType<typeof organizationSchema>>;
export const Organization = model('Organization', organizationSchema);

/* ------------------------------- memberships ------------------------------ */

/** A user's role inside one organization, with the hostels they may access. */
const membershipSchema = new Schema(
  {
    userId: { type: ObjectId, ref: 'User', required: true },
    organizationId: { type: ObjectId, ref: 'Organization', required: true },
    role: { type: String, enum: ROLES, required: true },
    status: { type: String, enum: MEMBERSHIP_STATUSES, default: 'active', required: true },
    hostelAccess: { type: String, enum: HOSTEL_ACCESS, default: 'selected', required: true },
    hostelIds: { type: [{ type: ObjectId, ref: 'Hostel' }], default: [] },
    extraPermissions: { type: [String], default: [] },
    revokedPermissions: { type: [String], default: [] },
    studentId: { type: ObjectId, ref: 'Student' },
    /** Member IDs ("ASYN00001"), one for each hostel the owner or staff member works in. */
    memberCodes: {
      type: [new Schema({ hostelId: { type: ObjectId, ref: 'Hostel', required: true }, code: { type: String, required: true } }, { _id: false })],
      default: [],
    },
    invitedBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
membershipSchema.index({ userId: 1, status: 1 });
membershipSchema.index({ organizationId: 1, userId: 1, role: 1 }, { unique: true });
// A user can own at most one organization.
membershipSchema.index(
  { userId: 1 },
  { unique: true, partialFilterExpression: { role: 'owner' }, name: 'one_owned_org_per_user' },
);
export type MembershipDoc = HydratedDocument<InferSchemaType<typeof membershipSchema>>;
export const Membership = model('Membership', membershipSchema);

/* --------------------------------- sessions ------------------------------- */

/** One logged-in device. The refresh token is stored only as a hash. */
const sessionSchema = new Schema(
  {
    userId: { type: ObjectId, ref: 'User', required: true, index: true },
    refreshHash: { type: String, required: true },
    prevRefreshHash: { type: String },
    rotatedAt: { type: Date },
    activeMembershipId: { type: ObjectId, ref: 'Membership' },
    device: {
      platform: { type: String, enum: DEVICE_PLATFORMS },
      name: { type: String },
      appVersion: { type: String },
    },
    ip: { type: String },
    userAgent: { type: String },
    lastUsedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date },
    revokeReason: { type: String },
  },
  { timestamps: true },
);
// Keep ended sessions for 30 days as login history, then let MongoDB delete them.
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 30 * 86_400 });
export type SessionDoc = HydratedDocument<InferSchemaType<typeof sessionSchema>>;
export const Session = model('Session', sessionSchema);

/* ----------------------------------- OTPs --------------------------------- */

const otpChallengeSchema = new Schema(
  {
    phone: { type: String, required: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, default: 0, required: true },
    expiresAt: { type: Date, required: true },
    consumedAt: { type: Date },
    ip: { type: String },
    /** What the SMS gateway said: its job id, or why it refused. Lets a missing SMS be traced. */
    smsJobId: { type: String },
    smsError: { type: String },
  },
  { timestamps: true },
);
otpChallengeSchema.index({ phone: 1, createdAt: -1 });
// Kept for a day so per-phone rate limits can count them.
otpChallengeSchema.index({ createdAt: 1 }, { expireAfterSeconds: 86_400 });
export const OtpChallenge = model('OtpChallenge', otpChallengeSchema);

/* ------------------------------ push devices ------------------------------ */

const deviceTokenSchema = new Schema(
  {
    userId: { type: ObjectId, ref: 'User', required: true, index: true },
    sessionId: { type: ObjectId, ref: 'Session', required: true, index: true },
    token: { type: String, required: true, unique: true },
    platform: { type: String, enum: DEVICE_PLATFORMS, required: true },
    lastSeenAt: { type: Date, required: true },
  },
  { timestamps: true },
);
export const DeviceToken = model('DeviceToken', deviceTokenSchema);

/* -------------------------------- audit log ------------------------------- */

const auditLogSchema = new Schema(
  {
    organizationId: { type: ObjectId, ref: 'Organization' },
    actorUserId: { type: ObjectId, ref: 'User', required: true },
    action: { type: String, required: true },
    entityType: { type: String, required: true },
    entityId: { type: ObjectId },
    meta: { type: Schema.Types.Mixed },
    ip: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
auditLogSchema.index({ organizationId: 1, createdAt: -1 });
auditLogSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });
export const AuditLog = model('AuditLog', auditLogSchema);
