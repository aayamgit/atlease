import { model, Schema, type HydratedDocument, type InferSchemaType, type Types } from 'mongoose';

const { ObjectId } = Schema.Types;

/* --------------------------- WhatsApp live chat ---------------------------- */

export const WA_DIRECTIONS = ['in', 'out'] as const;
export const WA_MESSAGE_STATUSES = ['received', 'pending', 'sent', 'delivered', 'read', 'failed'] as const;
export type WaMessageStatus = (typeof WA_MESSAGE_STATUSES)[number];

/**
 * One chat per WhatsApp user on the Atlease number. The person is matched to a User and a tenant
 * (Student) by phone, so the inbox shows who they are and which business they belong to.
 */
const waChatSchema = new Schema(
  {
    /** WhatsApp ID: digits with country code, e.g. "919876543210". */
    waId: { type: String, required: true, unique: true },
    /** The name on their WhatsApp profile. */
    profileName: { type: String },
    userId: { type: ObjectId, ref: 'User' },
    studentId: { type: ObjectId, ref: 'Student' },
    /** The business of the matched tenant, so chats can be shown per organization. */
    organizationId: { type: ObjectId, ref: 'Organization' },
    hostelId: { type: ObjectId, ref: 'Hostel' },
    lastMessageAt: { type: Date },
    lastMessageText: { type: String },
    lastMessageDirection: { type: String, enum: WA_DIRECTIONS },
    lastMessageId: { type: ObjectId, ref: 'WaMessage' },
    /** Status of the last message, for the ticks in the chat list. */
    lastMessageStatus: { type: String, enum: WA_MESSAGE_STATUSES },
    /** Their latest message: free-form replies are allowed for 24 hours after it. */
    lastInboundAt: { type: Date },
    unreadCount: { type: Number, default: 0, required: true },
  },
  { timestamps: true },
);
waChatSchema.index({ lastMessageAt: -1 });
waChatSchema.index({ organizationId: 1, lastMessageAt: -1 });
export type WaChatDoc = HydratedDocument<InferSchemaType<typeof waChatSchema>>;
export type WaChatRecord = InferSchemaType<typeof waChatSchema> & { _id: Types.ObjectId };
export const WaChat = model('WaChat', waChatSchema);

/** One message in a chat, either way. Media is copied to our private storage under `mediaKey`. */
const waMessageSchema = new Schema(
  {
    chatId: { type: ObjectId, ref: 'WaChat', required: true },
    /** Meta's message id (wamid). Unique: Meta sends the same webhook more than once. */
    waMessageId: { type: String },
    direction: { type: String, enum: WA_DIRECTIONS, required: true },
    /** text, image, video, audio, document, sticker, template, location, … */
    type: { type: String, required: true, default: 'text' },
    /** The text, the media's caption, or the filled-in template. */
    text: { type: String },
    /** Meta's media id of an incoming file, kept until our copy is saved. */
    mediaId: { type: String },
    mediaKey: { type: String },
    mimeType: { type: String },
    fileName: { type: String },
    fileSize: { type: Number },
    templateName: { type: String },
    status: { type: String, enum: WA_MESSAGE_STATUSES, required: true },
    error: { type: String },
    sentBy: { type: ObjectId, ref: 'User' },
    sentByName: { type: String },
    timestamp: { type: Date, required: true },
  },
  { timestamps: true },
);
waMessageSchema.index({ chatId: 1, timestamp: -1 });
waMessageSchema.index({ waMessageId: 1 }, { unique: true, sparse: true });
export type WaMessageDoc = HydratedDocument<InferSchemaType<typeof waMessageSchema>>;
export type WaMessageRecord = InferSchemaType<typeof waMessageSchema> & { _id: Types.ObjectId };
export const WaMessage = model('WaMessage', waMessageSchema);
