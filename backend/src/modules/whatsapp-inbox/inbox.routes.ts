import { normalizePhone } from '@atlease/shared';
import cors from 'cors';
import express, { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env';
import { audit } from '../../lib/audit';
import { getAuth } from '../../lib/auth-context';
import { AppError, badRequest, forbidden, notFound } from '../../lib/errors';
import { idParam, isObjectIdString } from '../../lib/ids';
import { logger } from '../../lib/logger';
import { storage } from '../../lib/storage';
import { parse } from '../../lib/validate';
import { authenticate, requireSuperAdmin } from '../../middleware/auth';
import { User } from '../../models/identity';
import { Student } from '../../models/residents';
import { WaChat, WaMessage, type WaChatDoc } from '../../models/whatsapp';
import {
  chatConfigured,
  fillTemplate,
  HEADER_FILES,
  listChatTemplates,
  MEDIA_LIMITS,
  mediaKindFor,
  savedHeaderMedia,
  sendMedia,
  sendTemplate,
  sendText,
  uploadMedia,
  uploadTemplateSample,
  validWebhookSignature,
  type ChatTemplate,
} from './cloud-api';
import {
  baseMime,
  CHAT_POPULATE,
  chatFor,
  chatJson,
  markChatRead,
  messageJson,
  processWebhook,
  saveInboundMedia,
  senderOf,
  sendOut,
  storeChatFile,
  waIdOf,
  windowOpen,
  WINDOW_CLOSED,
} from './inbox.service';
import { linksAvailable, uploadLink, validMediaLink, validTemplateFileLink, validUploadLink } from './media-links';

const MAX_TEXT = 4096;

/* --------------------------------- webhook -------------------------------- */

/**
 * /v1/webhooks/whatsapp: Meta's webhook for the Atlease number. Mounted before the JSON parser:
 * the signature is checked over the exact raw body.
 *   GET   one-time verification: echoes hub.challenge when the verify token matches
 *   POST  incoming messages and delivery statuses
 */
export const whatsappWebhookRouter = Router();

whatsappWebhookRouter.get('/', (req, res) => {
  const token = env.WHATSAPP_VERIFY_TOKEN;
  const challenge = req.query['hub.challenge'];
  if (token && req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === token && typeof challenge === 'string') {
    res.status(200).type('text/plain').send(challenge);
    return;
  }
  res.sendStatus(403);
});

let lastWebhookJob: Promise<void> = Promise.resolve();
/** Resolves when the last webhook has been processed. For tests. */
export const webhookSettled = () => lastWebhookJob;

whatsappWebhookRouter.post('/', express.raw({ type: () => true, limit: '5mb' }), (req, res) => {
  if (!env.WHATSAPP_APP_SECRET) {
    logger.error('WHATSAPP_APP_SECRET is not set: WhatsApp webhook refused');
    res.sendStatus(503);
    return;
  }
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!validWebhookSignature(raw, req.get('x-hub-signature-256'))) {
    res.sendStatus(401);
    return;
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw.toString('utf8'));
  } catch {
    res.sendStatus(400);
    return;
  }
  // Answer at once: Meta retries a slow webhook, and repeats are skipped by wamid anyway.
  res.sendStatus(200);
  lastWebhookJob = processWebhook(payload).catch((err) => logger.error({ err }, 'WhatsApp webhook processing failed'));
});

/* ------------------------- files (signed, no login) ------------------------ */

/** The website, with and without "www.", plus any listed browser origins. */
function webOrigins(): string[] {
  const out = new Set(env.CORS_ORIGINS);
  try {
    const u = new URL(env.PUBLIC_WEB_URL);
    out.add(u.origin);
    const twin = u.hostname.startsWith('www.') ? u.hostname.slice(4) : `www.${u.hostname}`;
    out.add(`${u.protocol}//${twin}${u.port ? `:${u.port}` : ''}`);
  } catch {
    // PUBLIC_WEB_URL is validated as a URL at startup.
  }
  return [...out];
}

/**
 * /v1/public/whatsapp: chat files straight from the browser, on links the inbox signs.
 *   GET  /media/:messageId?exp&sig        one message's file
 *   POST /upload/:chatId?uid&exp&sig      send a file in a chat (raw body; X-File-Name, X-Caption)
 *   POST /template-file/:use?exp&sig      hand Meta a template header file (raw body; X-File-Name)
 * Mounted before the global CORS and JSON middleware.
 */
export const whatsappFilesRouter = Router();
whatsappFilesRouter.use(cors({ origin: webOrigins(), methods: ['GET', 'POST'], allowedHeaders: ['Content-Type', 'X-File-Name', 'X-Caption'] }));

/** Types a browser may show inline. Anything else is downloaded as a plain file. */
const INLINE_TYPES = /^(image\/(jpeg|png|webp|gif)|video\/(mp4|3gpp|webm)|audio\/(aac|mp4|mpeg|amr|ogg|opus|webm)|application\/pdf)$/;

const cleanFileName = (name: string) =>
  name.replace(/^.*[\\/]/, '').replace(/[\u0000-\u001f\u007f"]/g, '').trim().slice(0, 200);

whatsappFilesRouter.get('/media/:messageId', async (req, res) => {
  const id = String(req.params.messageId);
  if (!isObjectIdString(id) || !validMediaLink(id, req.query.exp, req.query.sig)) throw forbidden('This link has expired. Open the chat again.');
  const msg = await WaMessage.findById(id).select('mediaKey mimeType fileName').lean();
  if (!msg?.mediaKey) throw notFound('File');

  const range = req.get('range');
  const useRange = range && /^bytes=\d*-\d*$/.test(range) ? range : undefined;
  let file;
  try {
    file = await storage.get(msg.mediaKey, useRange);
  } catch (err) {
    const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status === 416) {
      res.status(416).end();
      return;
    }
    logger.warn({ err, messageId: id }, 'Chat file not found in storage');
    throw notFound('File');
  }
  const type = baseMime(msg.mimeType || file.contentType || 'application/octet-stream');
  const inline = INLINE_TYPES.test(type);
  const name = cleanFileName(msg.fileName || 'file') || 'file';
  res.status(file.contentRange ? 206 : 200);
  res.setHeader('Content-Type', inline ? type : 'application/octet-stream');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.setHeader('Accept-Ranges', 'bytes');
  if (file.contentRange) res.setHeader('Content-Range', file.contentRange);
  if (file.size !== undefined) res.setHeader('Content-Length', String(file.size));
  res.setHeader('Cache-Control', 'private, max-age=3600');
  // Shown inside the admin panel, which is on another origin.
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  file.body.on('error', (err) => {
    logger.warn({ err, messageId: id }, 'Chat file stream failed');
    res.destroy();
  });
  file.body.pipe(res);
});

const decodeHeader = (v: string | undefined) => {
  if (!v) return '';
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
};

whatsappFilesRouter.post(
  '/upload/:chatId',
  express.raw({ type: () => true, limit: MEDIA_LIMITS.document + 1024 }),
  async (req, res) => {
    const chatId = String(req.params.chatId);
    if (!isObjectIdString(chatId) || !validUploadLink(chatId, req.query.uid, req.query.exp, req.query.sig)) {
      throw forbidden('This upload link has expired. Try again.');
    }
    const chat = await WaChat.findById(chatId);
    if (!chat) throw notFound('Chat');
    if (!windowOpen(chat)) throw badRequest(WINDOW_CLOSED, 'WINDOW_CLOSED');
    if (!chatConfigured()) throw new AppError(503, 'WHATSAPP_NOT_SET_UP', 'WhatsApp is not set up on the server.');

    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (body.length === 0) throw badRequest('Choose a file to send');
    const mimeType = baseMime(req.get('content-type') || 'application/octet-stream');
    const kind = mediaKindFor(mimeType);
    if (body.length > MEDIA_LIMITS[kind]) {
      const what = { image: 'Photos', video: 'Videos', audio: 'Audio files', document: 'Documents' }[kind];
      throw badRequest(`WhatsApp allows ${what.toLowerCase()} up to ${MEDIA_LIMITS[kind] / (1024 * 1024)} MB`, 'FILE_TOO_LARGE');
    }
    const fileName = cleanFileName(decodeHeader(req.get('x-file-name'))) || `file.${mimeType.split('/')[1] ?? 'bin'}`;
    const caption = decodeHeader(req.get('x-caption')).trim().slice(0, 1024);

    // Our own copy, so the chat still shows the file after Meta drops it.
    let mediaKey: string | undefined;
    if (storage.isConfigured()) {
      mediaKey = await storeChatFile(chat.waId, body, mimeType, fileName).catch((err) => {
        logger.warn({ err }, 'Could not keep a copy of a sent WhatsApp file');
        return undefined;
      });
    }
    const sender = await senderOf(String(req.query.uid));
    const message = await sendOut(
      chat,
      sender,
      { type: kind, text: caption || undefined, mediaKey, mimeType, fileName, fileSize: body.length },
      async () => {
        const up = await uploadMedia(body, mimeType, fileName);
        if (!up.ok) return up;
        return sendMedia(chat.waId, kind, up.mediaId, caption || undefined, fileName);
      },
    );
    res.status(201).json({ data: { message } });
  },
);

whatsappFilesRouter.post('/template-file/:use', (req, _res, next) => {
  // Before the body is read: nobody without a link gets to send 100 MB.
  if (!validTemplateFileLink(String(req.params.use), req.query.exp, req.query.sig)) throw forbidden('This upload link has expired. Try again.');
  next();
}, express.raw({ type: () => true, limit: MEDIA_LIMITS.document + 1024 }), async (req, res) => {
  const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (body.length === 0) throw badRequest('Choose a file');
  const mimeType = baseMime(req.get('content-type') || '');
  const accepted = Object.values(HEADER_FILES).find((f) => (f.types as readonly string[]).includes(mimeType));
  if (!accepted) throw badRequest('Only a JPG or PNG photo, an MP4 video or a PDF can be used here');
  const limit = MEDIA_LIMITS[accepted.kind];
  if (body.length > limit) throw badRequest(`This file is too big: up to ${limit / (1024 * 1024)} MB`, 'FILE_TOO_LARGE');
  const fileName = cleanFileName(decodeHeader(req.get('x-file-name'))) || `file.${mimeType.split('/')[1]}`;
  const up = req.params.use === 'sample' ? await uploadTemplateSample(body, mimeType, fileName) : await uploadMedia(body, mimeType, fileName);
  if (!up.ok) throw new AppError(502, 'META_ERROR', up.error);
  res.status(201).json({ data: { id: 'handle' in up ? up.handle : up.mediaId, fileName } });
});

/* ---------------------------------- admin --------------------------------- */

/**
 * Super admin: the live chat inbox of the Atlease WhatsApp number. Mounted at
 * /v1/platform/whatsapp/inbox.
 *   GET  /chats                         chat list (?q= search, ?unread=1)
 *   POST /chats                         start a chat with a number: approved template only
 *   GET  /chats/:id/messages            one chat's messages (?before= for older); marks it read
 *   POST /chats/:id/messages            reply with text, inside the 24-hour window
 *   POST /chats/:id/upload-link         a signed link to send a file straight to the API
 *   POST /chats/:id/template            send an approved template, any time
 *   POST /bulk                          send one approved template to up to 20 numbers
 *   POST /messages/:id/fetch-media      try again to save an incoming file
 *   GET  /templates                     approved templates
 */
export const platformWhatsappInboxRouter = Router();
platformWhatsappInboxRouter.use(authenticate, requireSuperAdmin);

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function chatById(id: string | string[] | undefined): Promise<WaChatDoc> {
  const chat = await WaChat.findById(idParam(id, 'Chat'));
  if (!chat) throw notFound('Chat');
  return chat;
}

function requireConfigured() {
  if (!chatConfigured()) {
    throw new AppError(503, 'WHATSAPP_NOT_SET_UP', 'Set WHATSAPP_META_TOKEN and WHATSAPP_PHONE_NUMBER_ID on the server first.');
  }
}

platformWhatsappInboxRouter.get('/chats', async (req, res) => {
  const filter: Record<string, unknown> = { lastMessageAt: { $type: 'date' } };
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  if (q) {
    const rx = { $regex: escapeRegex(q), $options: 'i' };
    const or: Record<string, unknown>[] = [{ profileName: rx }];
    const digits = q.replace(/\D/g, '');
    if (digits.length >= 3) or.push({ waId: { $regex: escapeRegex(digits) } });
    const [students, users] = await Promise.all([
      Student.find({ name: rx }).select('_id').limit(300).lean(),
      User.find({ name: rx }).select('_id').limit(300).lean(),
    ]);
    if (students.length) or.push({ studentId: { $in: students.map((s) => s._id) } });
    if (users.length) or.push({ userId: { $in: users.map((u) => u._id) } });
    filter.$or = or;
  }
  if (req.query.unread === '1') filter.unreadCount = { $gt: 0 };
  const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 300);
  const [chats, totals] = await Promise.all([
    WaChat.find(filter).sort({ lastMessageAt: -1 }).limit(limit).populate(CHAT_POPULATE).lean(),
    WaChat.aggregate<{ unread: number; chats: number }>([
      { $match: { unreadCount: { $gt: 0 } } },
      { $group: { _id: null, unread: { $sum: '$unreadCount' }, chats: { $sum: 1 } } },
    ]),
  ]);
  res.json({
    data: {
      configured: chatConfigured(),
      webhookReady: Boolean(env.WHATSAPP_APP_SECRET && env.WHATSAPP_VERIFY_TOKEN),
      filesReady: linksAvailable(),
      unreadTotal: totals[0]?.unread ?? 0,
      unreadChats: totals[0]?.chats ?? 0,
      chats: chats.map(chatJson),
    },
  });
});

platformWhatsappInboxRouter.get('/chats/:id/messages', async (req, res) => {
  const chat = await chatById(req.params.id);
  const filter: Record<string, unknown> = { chatId: chat._id };
  const before = typeof req.query.before === 'string' ? new Date(req.query.before) : null;
  const older = Boolean(before && !Number.isNaN(before.getTime()));
  if (older) filter.timestamp = { $lt: before };
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
  const messages = (await WaMessage.find(filter).sort({ timestamp: -1, _id: -1 }).limit(limit).lean()).reverse();
  if (!older) await markChatRead(chat);
  await chat.populate(CHAT_POPULATE);
  res.json({ data: { chat: chatJson(chat.toObject()), messages: messages.map(messageJson), hasMore: messages.length === limit } });
});

const textSchema = z.object({ text: z.string().trim().min(1, 'Type a message first').max(MAX_TEXT, `A message can be up to ${MAX_TEXT} characters`) });

platformWhatsappInboxRouter.post('/chats/:id/messages', async (req, res) => {
  const chat = await chatById(req.params.id);
  const { text } = parse(textSchema, req.body);
  if (!windowOpen(chat)) throw badRequest(WINDOW_CLOSED, 'WINDOW_CLOSED');
  requireConfigured();
  const message = await sendOut(chat, await senderOf(getAuth(req).userId), { type: 'text', text }, () => sendText(chat.waId, text));
  res.status(201).json({ data: { message } });
});

platformWhatsappInboxRouter.post('/chats/:id/upload-link', async (req, res) => {
  const chat = await chatById(req.params.id);
  if (!windowOpen(chat)) throw badRequest(WINDOW_CLOSED, 'WINDOW_CLOSED');
  requireConfigured();
  const url = uploadLink(String(chat._id), getAuth(req).userId);
  if (!url) throw new AppError(503, 'PUBLIC_API_URL_NOT_SET', 'Set PUBLIC_API_URL on the server to send files.');
  res.json({ data: { url, limits: MEDIA_LIMITS } });
});

platformWhatsappInboxRouter.get('/templates', async (_req, res) => {
  const list = await listChatTemplates();
  if (!list.ok) throw new AppError(502, 'META_ERROR', list.error);
  res.json({ data: list.templates });
});

const templateSchema = z.object({
  name: z.string().trim().min(1),
  language: z.string().trim().min(2),
  params: z.array(z.string().trim().max(1024)).max(20).default([]),
  linkParam: z.string().trim().max(2000).optional(),
  /** The header's file, uploaded first on a template-file link. Left out: the template's own file. */
  media: z.object({ id: z.string().regex(/^\d{1,40}$/), fileName: z.string().trim().max(200).optional() }).optional(),
});

async function approvedTemplate(input: { name: string; language: string }): Promise<ChatTemplate> {
  const list = await listChatTemplates();
  if (!list.ok) throw new AppError(502, 'META_ERROR', list.error);
  const t = list.templates.find((x) => x.name === input.name && x.language === input.language);
  if (!t) throw badRequest('Template not found, or not approved yet');
  return t;
}

async function sendTemplateIn(chat: WaChatDoc, userId: string, input: z.output<typeof templateSchema>, template?: ChatTemplate) {
  const t = template ?? (await approvedTemplate(input));
  if (!t.supported) throw badRequest('This kind of template cannot be sent here. Send it from WhatsApp Manager.');
  const media = input.media ?? (t.headerFile ? await savedHeaderMedia(t.name, t.headerFile, t.headerFileUrl) : null);
  if (t.headerFile && !media) throw badRequest(`Choose the ${HEADER_FILES[t.headerFile].what} for the top of the message`);
  const params = input.params.slice(0, t.bodyParams);
  if (params.length < t.bodyParams || params.some((p) => !p)) throw badRequest(`Fill all ${t.bodyParams} values of the template`);
  if (/[\n\t]| {5,}/.test(params.join(''))) throw badRequest('Template values cannot have line breaks, tabs or long runs of spaces');
  if (t.linkButtonIndex !== null && !input.linkParam) throw badRequest('Fill the end of the link for the button');
  const fileLabel = t.headerFile && { IMAGE: '📷 Photo', VIDEO: '🎥 Video', DOCUMENT: `📄 ${media?.fileName || 'Document'}` }[t.headerFile];
  const text = [t.header ?? fileLabel, fillTemplate(t.body, params), t.footer].filter(Boolean).join('\n\n');
  return sendOut(chat, await senderOf(userId), { type: 'template', text, templateName: t.name }, () =>
    sendTemplate(chat.waId, t, params, input.linkParam, media ?? undefined),
  );
}

platformWhatsappInboxRouter.post('/chats/:id/template', async (req, res) => {
  const chat = await chatById(req.params.id);
  const input = parse(templateSchema, req.body);
  requireConfigured();
  const message = await sendTemplateIn(chat, getAuth(req).userId, input);
  res.status(201).json({ data: { message, chatId: String(chat._id) } });
});

/** A new conversation: WhatsApp lets a business open one only with an approved template. */
platformWhatsappInboxRouter.post('/chats', async (req, res) => {
  const input = parse(templateSchema.extend({ phone: z.string().trim().min(1, 'Enter a mobile number') }), req.body);
  const phone = normalizePhone(input.phone);
  if (!phone) throw badRequest('Enter a valid mobile number');
  requireConfigured();
  const chat = await chatFor(waIdOf(phone));
  const message = await sendTemplateIn(chat, getAuth(req).userId, input);
  await audit(req, { action: 'whatsapp_chat.start', entityType: 'WaChat', entityId: chat._id, meta: { to: phone, template: input.name } });
  res.status(201).json({ data: { message, chatId: String(chat._id) } });
});

const BULK_MAX = 20;
const BULK_AT_ONCE = 5;
const bulkSchema = templateSchema.omit({ params: true, linkParam: true }).extend({
  recipients: z
    .array(templateSchema.pick({ params: true, linkParam: true }).extend({ phone: z.string().trim().max(30) }))
    .min(1, 'Add at least one number')
    .max(BULK_MAX),
});

/**
 * One batch of a bulk send. The page sends its list batch by batch, so it can show progress and stop.
 * One bad number never stops the others: each gets its own result, in the order given. Every
 * message is kept in that person's chat, where its delivery shows.
 */
platformWhatsappInboxRouter.post('/bulk', async (req, res) => {
  const { recipients, ...input } = parse(bulkSchema, req.body);
  requireConfigured();
  const { userId } = getAuth(req);
  const template = await approvedTemplate(input);
  // Once for the whole batch, not once per number.
  const media = input.media ?? (template.headerFile ? await savedHeaderMedia(template.name, template.headerFile, template.headerFileUrl) : null) ?? undefined;

  const results: { phone: string; ok: boolean; error: string | null }[] = [];
  const seen = new Set<string>();
  const sendOne = async (r: (typeof recipients)[number], i: number) => {
    const phone = normalizePhone(r.phone);
    let error: string | null = null;
    if (!phone) error = 'Not a valid mobile number';
    else if (seen.has(phone)) error = 'This number is in the list twice';
    else {
      seen.add(phone);
      try {
        const chat = await chatFor(waIdOf(phone));
        const message = await sendTemplateIn(chat, userId, { ...input, media, params: r.params, linkParam: r.linkParam }, template);
        if (message.status === 'failed') error = message.error || 'Not sent';
      } catch (err) {
        if (!(err instanceof AppError)) logger.error({ err }, 'Bulk WhatsApp message failed');
        error = err instanceof AppError ? err.message : 'Could not send';
      }
    }
    results[i] = { phone: phone ?? r.phone, ok: !error, error };
  };
  for (let i = 0; i < recipients.length; i += BULK_AT_ONCE) {
    await Promise.all(recipients.slice(i, i + BULK_AT_ONCE).map((r, j) => sendOne(r, i + j)));
  }
  await audit(req, {
    action: 'whatsapp_chat.bulk',
    entityType: 'WhatsAppTemplate',
    meta: { template: template.name, total: results.length, sent: results.filter((r) => r.ok).length },
  });
  res.json({ data: { results } });
});

platformWhatsappInboxRouter.post('/messages/:id/fetch-media', async (req, res) => {
  const msg = await WaMessage.findById(idParam(req.params.id, 'Message'));
  if (!msg) throw notFound('Message');
  const chat = await WaChat.findById(msg.chatId).select('waId').lean();
  if (!chat) throw notFound('Chat');
  if (!msg.mediaKey) {
    if (!storage.isConfigured()) throw new AppError(503, 'STORAGE_NOT_CONFIGURED', 'File storage is not set up on this server yet.');
    const ok = await saveInboundMedia(msg, chat.waId).catch(() => false);
    if (!ok) throw new AppError(502, 'MEDIA_GONE', 'WhatsApp no longer has this file.');
  }
  res.json({ data: { message: messageJson(msg.toObject()) } });
});
