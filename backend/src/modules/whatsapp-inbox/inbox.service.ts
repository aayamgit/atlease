import { formatPhone } from '@atlease/shared';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { env } from '../../config/env';
import { isDuplicateKeyError } from '../../lib/ids';
import { logger } from '../../lib/logger';
import { storage, storageKey } from '../../lib/storage';
import { Organization, User } from '../../models/identity';
import { Student } from '../../models/residents';
import { WaChat, WaMessage, type WaChatDoc, type WaMessageDoc, type WaMessageStatus } from '../../models/whatsapp';
import { downloadMedia, markRead, type SendResult } from './cloud-api';
import { mediaLink } from './media-links';

/** Free-form replies are allowed for 24 hours after the person's last message. */
export const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;
const MEDIA_TYPES = new Set(['image', 'video', 'audio', 'document', 'sticker']);

/* --------------------------------- helpers -------------------------------- */

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp',
  'video/mp4': '.mp4', 'video/3gpp': '.3gp',
  'audio/ogg': '.ogg', 'audio/mpeg': '.mp3', 'audio/mp4': '.m4a', 'audio/aac': '.aac', 'audio/amr': '.amr',
  'application/pdf': '.pdf',
};

export const baseMime = (mimeType: string) => mimeType.split(';')[0]!.trim().toLowerCase();

function extFor(mimeType: string, fileName?: string | null): string {
  const fromName = fileName ? path.extname(fileName).toLowerCase() : '';
  if (/^\.[a-z0-9]{1,8}$/.test(fromName)) return fromName;
  return EXT_BY_MIME[baseMime(mimeType)] ?? '';
}

/** Saves a chat file in private storage and returns its key. */
export async function storeChatFile(waId: string, body: Buffer, mimeType: string, fileName?: string | null): Promise<string> {
  const key = storageKey(`whatsapp/${waId}/${randomUUID()}${extFor(mimeType, fileName)}`);
  await storage.put(key, body, baseMime(mimeType));
  return key;
}

/** The line shown under the name in the chat list. */
export function previewText(type: string, text?: string | null, fileName?: string | null): string {
  const label: Record<string, string> = {
    image: '📷 Photo', video: '🎥 Video', audio: '🎤 Audio', sticker: 'Sticker',
    document: `📄 ${fileName || 'Document'}`, location: '📍 Location', contacts: '👤 Contact',
  };
  const l = label[type];
  if (!l) return (text ?? '').slice(0, 200);
  return (text ? `${l}: ${text}` : l).slice(0, 200);
}

function inboundText(m: any): string {
  switch (m.type) {
    case 'text': return m.text?.body ?? '';
    case 'image': case 'video': case 'document': return m[m.type]?.caption ?? '';
    case 'audio': case 'sticker': return '';
    case 'location':
      return [m.location?.name, m.location?.address].filter(Boolean).join(', ') || `${m.location?.latitude}, ${m.location?.longitude}`;
    case 'contacts':
      return (m.contacts ?? []).map((c: any) => `${c.name?.formatted_name ?? ''} ${c.phones?.[0]?.phone ?? ''}`.trim()).join('; ');
    case 'button': return m.button?.text ?? '';
    case 'interactive': return m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '';
    case 'reaction': return m.reaction?.emoji ? `Reacted ${m.reaction.emoji}` : 'Removed a reaction';
    default: return 'This message type is not supported here. Open WhatsApp on the phone to see it.';
  }
}

/** "+919876543210", "9876543210" or "91 98765 43210" -> "919876543210". */
export function waIdOf(e164: string): string {
  return e164.replace(/\D/g, '');
}

/**
 * The ways a number may be stored with us. Indian numbers: the last 10 digits, with "91" and with
 * "+91" in front. Other countries: only the full number.
 */
export function phoneVariants(waId: string): string[] {
  if (waId.length === 12 && waId.startsWith('91')) {
    const last10 = waId.slice(-10);
    return [`+91${last10}`, `91${last10}`, last10];
  }
  return [`+${waId}`, waId];
}

/** Who the number belongs to: their account, and the tenant record (current stay first). */
async function matchPerson(waId: string) {
  const phones = phoneVariants(waId);
  const [user, students] = await Promise.all([
    User.findOne({ phone: { $in: phones } }).select('_id').lean(),
    Student.find({ phone: { $in: phones } })
      .select('_id organizationId hostelId currentStayId updatedAt')
      .sort({ updatedAt: -1 })
      .limit(20)
      .lean(),
  ]);
  const student = students.find((s) => s.currentStayId) ?? students[0] ?? null;
  let organizationId = student?.organizationId;
  if (!organizationId && user) {
    organizationId = (await Organization.findOne({ ownerUserId: user._id }).select('_id').lean())?._id;
  }
  return {
    userId: user?._id,
    studentId: student?._id,
    organizationId,
    hostelId: student?.hostelId ?? undefined,
  };
}

/** The chat for a WhatsApp number, made on first contact. Unmatched chats are matched again. */
export async function chatFor(waId: string, profileName?: string): Promise<WaChatDoc> {
  const existing = await WaChat.findOne({ waId });
  if (existing) {
    let changed = false;
    if (profileName && existing.profileName !== profileName) {
      existing.profileName = profileName;
      changed = true;
    }
    if (!existing.userId && !existing.studentId) {
      const person = await matchPerson(waId);
      if (person.userId || person.studentId) {
        existing.set(person);
        changed = true;
      }
    }
    if (changed) await existing.save();
    return existing;
  }
  const person = await matchPerson(waId);
  try {
    return await WaChat.create({ waId, profileName, ...person, unreadCount: 0 });
  } catch (err) {
    if (isDuplicateKeyError(err)) return (await WaChat.findOne({ waId }))!;
    throw err;
  }
}

/** Moves the chat's "last message" forward, never back: webhooks can arrive out of order. */
async function setLastMessage(chatId: unknown, msg: WaMessageDoc) {
  await WaChat.updateOne(
    { _id: chatId, $or: [{ lastMessageAt: { $exists: false } }, { lastMessageAt: null }, { lastMessageAt: { $lte: msg.timestamp } }] },
    {
      $set: {
        lastMessageAt: msg.timestamp,
        lastMessageText: previewText(msg.type, msg.text, msg.fileName),
        lastMessageDirection: msg.direction,
        lastMessageId: msg._id,
        lastMessageStatus: msg.status,
      },
    },
  );
}

/* --------------------------------- webhook -------------------------------- */

export async function processWebhook(payload: any): Promise<void> {
  if (payload?.object !== 'whatsapp_business_account') return;
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== 'messages') continue;
      const value = change.value ?? {};
      // Only our number: the business account may have others.
      const to = value.metadata?.phone_number_id;
      if (env.WHATSAPP_PHONE_NUMBER_ID && to && String(to) !== env.WHATSAPP_PHONE_NUMBER_ID) continue;
      const names = new Map<string, string>();
      for (const c of value.contacts ?? []) if (c.wa_id && c.profile?.name) names.set(String(c.wa_id), String(c.profile.name));
      for (const m of value.messages ?? []) await saveInbound(m, names.get(String(m.from)));
      for (const s of value.statuses ?? []) await saveStatus(s);
    }
  }
}

async function saveInbound(m: any, profileName?: string) {
  if (!m?.from || !m?.id) return;
  const waId = waIdOf(String(m.from));
  if (!waId) return;
  const chat = await chatFor(waId, profileName);
  const seconds = Number(m.timestamp);
  const timestamp = Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000) : new Date();
  const type = String(m.type || 'text');
  const media = MEDIA_TYPES.has(type) ? (m[type] ?? {}) : null;

  let msg: WaMessageDoc;
  try {
    msg = await WaMessage.create({
      chatId: chat._id,
      waMessageId: String(m.id),
      direction: 'in',
      type,
      text: inboundText(m),
      status: 'received',
      timestamp,
      ...(media && { mediaId: media.id, mimeType: media.mime_type, fileName: media.filename }),
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) return; // Meta sent it again.
    throw err;
  }
  await WaChat.updateOne({ _id: chat._id }, { $inc: { unreadCount: 1 }, $max: { lastInboundAt: timestamp } });
  await setLastMessage(chat._id, msg);

  if (media?.id) {
    await saveInboundMedia(msg, waId).catch((err) => logger.warn({ err, messageId: String(msg._id) }, 'Could not save a WhatsApp file'));
  }
}

/** Copies an incoming file to our storage: Meta keeps it only for a while. */
export async function saveInboundMedia(msg: WaMessageDoc, waId: string): Promise<boolean> {
  if (!msg.mediaId || !storage.isConfigured()) return false;
  const file = await downloadMedia(msg.mediaId);
  if (!file) return false;
  msg.mediaKey = await storeChatFile(waId, file.body, file.mimeType, msg.fileName);
  msg.mimeType = baseMime(file.mimeType);
  msg.fileSize = file.body.length;
  await msg.save();
  return true;
}

const STATUS_RANK: Record<string, number> = { pending: 0, sent: 1, delivered: 2, read: 3 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function saveStatus(s: any) {
  if (!s?.id || !s?.status) return;
  const wamid = String(s.id);
  let msg = await WaMessage.findOne({ waMessageId: wamid });
  // The status can beat our own save of the id Meta gave back: look once more.
  if (!msg) {
    await sleep(1500);
    msg = await WaMessage.findOne({ waMessageId: wamid });
  }
  if (!msg || msg.direction !== 'out') return;

  const status = String(s.status);
  if (status === 'failed') {
    if (msg.status === 'read') return;
    const e = s.errors?.[0];
    msg.status = 'failed';
    msg.error = e?.error_data?.details || e?.message || e?.title || 'Not delivered';
  } else if (status in STATUS_RANK && STATUS_RANK[status]! > (STATUS_RANK[msg.status] ?? 99)) {
    // Ranked: a late "delivered" never undoes "read", and nothing undoes "failed".
    msg.status = status as WaMessageStatus;
  } else {
    return;
  }
  await msg.save();
  await WaChat.updateOne({ _id: msg.chatId, lastMessageId: msg._id }, { $set: { lastMessageStatus: msg.status } });
}

/* ---------------------------------- admin --------------------------------- */

export const replyWindowEndsAt = (lastInboundAt?: Date | null) =>
  lastInboundAt ? new Date(lastInboundAt.getTime() + REPLY_WINDOW_MS) : null;

export const windowOpen = (chat: { lastInboundAt?: Date | null }) => {
  const ends = replyWindowEndsAt(chat.lastInboundAt);
  return Boolean(ends && ends.getTime() > Date.now());
};

export const WINDOW_CLOSED =
  'More than 24 hours have passed since this person last wrote. WhatsApp allows only an approved template until they message again.';

type Named = { _id: unknown; name?: string | null } | null | undefined;
const nameOf = (v: unknown) => (v && typeof v === 'object' && 'name' in v ? ((v as Named)?.name ?? null) : null);

/** A chat for the inbox. Expects studentId, userId, organizationId and hostelId populated with names. */
export function chatJson(chat: any) {
  const ends = replyWindowEndsAt(chat.lastInboundAt);
  const student = chat.studentId && typeof chat.studentId === 'object' && 'name' in chat.studentId ? chat.studentId : null;
  return {
    id: String(chat._id),
    waId: chat.waId as string,
    phone: formatPhone(`+${chat.waId}`),
    profileName: (chat.profileName as string | undefined) ?? null,
    studentName: nameOf(student),
    studentStatus: (student?.status as string | undefined) ?? null,
    userName: nameOf(chat.userId),
    organizationName: nameOf(chat.organizationId),
    hostelName: nameOf(chat.hostelId),
    lastMessageAt: chat.lastMessageAt ?? null,
    lastMessageText: chat.lastMessageText ?? null,
    lastMessageDirection: chat.lastMessageDirection ?? null,
    lastMessageStatus: chat.lastMessageStatus ?? null,
    unreadCount: chat.unreadCount ?? 0,
    replyWindowEndsAt: ends,
    canReply: Boolean(ends && ends.getTime() > Date.now()),
  };
}

export const CHAT_POPULATE = [
  { path: 'studentId', select: 'name status' },
  { path: 'userId', select: 'name' },
  { path: 'organizationId', select: 'name' },
  { path: 'hostelId', select: 'name' },
];

export function messageJson(m: any) {
  return {
    id: String(m._id),
    direction: m.direction as 'in' | 'out',
    type: m.type as string,
    text: (m.text as string | undefined) ?? '',
    mediaUrl: m.mediaKey ? mediaLink(String(m._id)) : null,
    hasMedia: Boolean(m.mediaKey || m.mediaId),
    mimeType: m.mimeType ?? null,
    fileName: m.fileName ?? null,
    fileSize: m.fileSize ?? null,
    templateName: m.templateName ?? null,
    status: m.status as WaMessageStatus,
    error: m.error ?? null,
    sentByName: m.sentByName ?? null,
    timestamp: m.timestamp as Date,
  };
}

/** Clears the unread count and sends blue ticks for their latest message. */
export async function markChatRead(chat: WaChatDoc): Promise<void> {
  if (!chat.unreadCount) return;
  chat.unreadCount = 0;
  await chat.save();
  const lastIn = await WaMessage.findOne({ chatId: chat._id, direction: 'in' }).sort({ timestamp: -1 }).select('waMessageId').lean();
  if (lastIn?.waMessageId) markRead(lastIn.waMessageId).catch(() => {});
}

export async function senderOf(userId: string): Promise<{ userId: string; name: string }> {
  const user = await User.findById(userId).select('name phone').lean();
  return { userId, name: user?.name || (user?.phone ? formatPhone(user.phone) : 'Atlease') };
}

/** Saves an outgoing message as pending, sends it, and records what WhatsApp said. */
export async function sendOut(
  chat: WaChatDoc,
  /** No userId: the server sent it by itself. */
  sender: { userId?: string; name: string },
  fields: { type: string; text?: string | undefined; mediaKey?: string | undefined; mimeType?: string; fileName?: string; fileSize?: number; templateName?: string },
  send: () => Promise<SendResult>,
) {
  const msg = await WaMessage.create({
    chatId: chat._id,
    direction: 'out',
    status: 'pending',
    sentBy: sender.userId,
    sentByName: sender.name,
    timestamp: new Date(),
    ...fields,
  });
  const result = await send();
  if (result.ok) {
    msg.status = 'sent';
    if (result.messageId) msg.waMessageId = result.messageId;
  } else {
    msg.status = 'failed';
    msg.error = result.error;
  }
  // The chat first: once the message has its wamid, status webhooks may move both forward.
  await setLastMessage(chat._id, msg);
  await msg.save();
  return messageJson(msg.toObject());
}
