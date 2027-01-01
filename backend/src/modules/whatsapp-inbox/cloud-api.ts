/**
 * Live chat on the Atlease WhatsApp number, straight on Meta's Cloud API (graph.facebook.com):
 * text, media upload and send, media download, read receipts, templates and the webhook signature.
 * Same token, number and account as the template page (WHATSAPP_META_TOKEN, WHATSAPP_PHONE_NUMBER_ID,
 * WHATSAPP_WABA_ID). Sends return a result instead of throwing, so a refused message is saved as failed.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../../config/env';
import { logger } from '../../lib/logger';

export const chatConfigured = () => Boolean(env.WHATSAPP_META_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID);

/** Meta signs each webhook body with the app secret: `X-Hub-Signature-256: sha256=<hex>`. */
export function validWebhookSignature(rawBody: Buffer, header: string | undefined): boolean {
  const secret = env.WHATSAPP_APP_SECRET;
  if (!secret || !header?.startsWith('sha256=')) return false;
  const given = Buffer.from(header.slice('sha256='.length), 'hex');
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * A short reason for a request that never got an answer, such as ENOTFOUND or TimeoutError. Only
 * codes and names: the message of a bad header would quote the token.
 */
function failureCode(err: unknown): string {
  const e = err as { name?: string; code?: string; message?: string; cause?: { code?: string; name?: string } } | null;
  if (e?.name === 'TypeError' && !e.cause) {
    if (/header|ByteString/i.test(e.message ?? '')) return 'bad_characters_in_WHATSAPP_META_TOKEN';
    if (/url/i.test(e.message ?? '')) return 'bad_WHATSAPP_PHONE_NUMBER_ID_or_API_VERSION';
  }
  const code = e?.cause?.code || e?.code || e?.cause?.name || e?.name || 'unknown';
  return /^[A-Za-z_]{2,60}$/.test(code) ? code : 'unknown';
}

type GraphResult = { ok: true; data: any } | { ok: false; status: number; error: string };

async function graph(path: string, init: { method?: string; json?: object; form?: FormData; file?: Buffer } = {}): Promise<GraphResult> {
  if (!chatConfigured()) return { ok: false, status: 503, error: 'WhatsApp is not set up on the server.' };
  const headers: Record<string, string> = { Authorization: `Bearer ${env.WHATSAPP_META_TOKEN}` };
  if (init.json) headers['Content-Type'] = 'application/json';
  // Meta's resumable upload takes the plain bytes and wants the token under another name.
  if (init.file) Object.assign(headers, { Authorization: `OAuth ${env.WHATSAPP_META_TOKEN}`, file_offset: '0', 'Content-Type': 'application/octet-stream' });
  try {
    const res = await fetch(`https://graph.facebook.com/${env.WHATSAPP_API_VERSION}/${path}`, {
      method: init.method ?? (init.json || init.form || init.file ? 'POST' : 'GET'),
      headers,
      body: init.json ? JSON.stringify(init.json) : init.file ? new Uint8Array(init.file) : init.form,
      signal: AbortSignal.timeout(60_000),
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok || data?.error) {
      const e = data?.error ?? {};
      const text = e.error_user_msg || e.error_data?.details || e.message || `WhatsApp refused the request (${res.status})`;
      logger.warn({ status: res.status, code: e.code, message: e.message }, 'WhatsApp Cloud API refused a request');
      return { ok: false, status: res.status, error: e.code ? `${text} (Meta code ${e.code})` : text };
    }
    return { ok: true, data };
  } catch (err) {
    logger.error({ err }, 'WhatsApp Cloud API request failed');
    return { ok: false, status: 0, error: `Could not reach WhatsApp (${failureCode(err)}). Please try again.` };
  }
}

export type SendResult = { ok: true; messageId: string | undefined } | { ok: false; error: string };

async function sendMessage(body: Record<string, unknown>): Promise<SendResult> {
  const r = await graph(`${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    json: { messaging_product: 'whatsapp', recipient_type: 'individual', ...body },
  });
  return r.ok ? { ok: true, messageId: r.data?.messages?.[0]?.id } : { ok: false, error: r.error };
}

export const sendText = (to: string, text: string) => sendMessage({ to, type: 'text', text: { body: text, preview_url: false } });

export type MediaKind = 'image' | 'video' | 'audio' | 'document';

/** Which WhatsApp message type a file goes out as. Anything Meta cannot show inline goes as a document. */
export function mediaKindFor(mimeType: string): MediaKind {
  if (mimeType === 'image/jpeg' || mimeType === 'image/png') return 'image';
  if (mimeType === 'video/mp4' || mimeType === 'video/3gpp') return 'video';
  if (/^audio\/(aac|mp4|mpeg|amr|ogg)$/.test(mimeType)) return 'audio';
  return 'document';
}

/** Meta's limits per type. */
export const MEDIA_LIMITS: Record<MediaKind, number> = {
  image: 5 * 1024 * 1024,
  video: 16 * 1024 * 1024,
  audio: 16 * 1024 * 1024,
  document: 100 * 1024 * 1024,
};

export async function uploadMedia(file: Buffer, mimeType: string, fileName: string): Promise<{ ok: true; mediaId: string } | { ok: false; error: string }> {
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', mimeType);
  form.append('file', new Blob([new Uint8Array(file)], { type: mimeType }), fileName);
  const r = await graph(`${env.WHATSAPP_PHONE_NUMBER_ID}/media`, { form });
  if (r.ok && r.data?.id) return { ok: true, mediaId: String(r.data.id) };
  return { ok: false, error: r.ok ? 'WhatsApp did not take the file.' : r.error };
}

let appId = '';

/** Gives Meta the sample file of a template header. Returns the handle that creating the template needs. */
export async function uploadTemplateSample(file: Buffer, mimeType: string, fileName: string): Promise<{ ok: true; handle: string } | { ok: false; error: string }> {
  if (!appId) {
    const app = await graph('app?fields=id');
    if (!app.ok) return { ok: false, error: app.error };
    appId = String(app.data?.id ?? '');
  }
  const q = new URLSearchParams({ file_name: fileName, file_length: String(file.length), file_type: mimeType });
  const session = await graph(`${appId}/uploads?${q.toString()}`, { method: 'POST' });
  if (!session.ok) return { ok: false, error: session.error };
  const done = await graph(String(session.data?.id ?? ''), { file });
  if (!done.ok) return { ok: false, error: done.error };
  return done.data?.h ? { ok: true, handle: String(done.data.h) } : { ok: false, error: 'Meta did not take the file.' };
}

/** What Meta accepts in a template header. */
export const HEADER_FILES = {
  IMAGE: { kind: 'image', types: ['image/jpeg', 'image/png'], what: 'JPG or PNG photo' },
  VIDEO: { kind: 'video', types: ['video/mp4'], what: 'MP4 video' },
  DOCUMENT: { kind: 'document', types: ['application/pdf'], what: 'PDF' },
} as const;
export type HeaderFileFormat = keyof typeof HEADER_FILES;
export const isHeaderFile = (format: string | undefined): format is HeaderFileFormat => format !== undefined && Object.hasOwn(HEADER_FILES, format);

export interface HeaderMedia {
  id: string;
  fileName?: string | undefined;
}

/** Downloads the file a template was made with, from the link Meta shows for it. Null when there is none. */
export async function downloadHeaderSample(format: HeaderFileFormat, link: string | null | undefined): Promise<{ body: Buffer; mimeType: string } | null> {
  if (!link || !URL.canParse(link)) return null;
  const url = new URL(link);
  // Only Meta's own file servers.
  if (url.protocol !== 'https:' || !/\.(whatsapp\.net|fbcdn\.net|fbsbx\.com)$/.test(url.hostname)) return null;
  const { kind, types } = HEADER_FILES[format];
  try {
    const res = await fetch(url.href, { signal: AbortSignal.timeout(60_000), redirect: 'error' });
    if (!res.ok || Number(res.headers.get('content-length') ?? 0) > MEDIA_LIMITS[kind]) return null;
    const body = Buffer.from(await res.arrayBuffer());
    if (!body.length || body.length > MEDIA_LIMITS[kind]) return null;
    return { body, mimeType: format === 'IMAGE' && body[0] === 0x89 ? 'image/png' : types[0] };
  } catch (err) {
    logger.warn({ err }, 'Could not download a template header file');
    return null;
  }
}

/** Files already uploaded for sending. Meta keeps them 30 days; ours are used again for a week. */
const savedMedia = new Map<string, { media: HeaderMedia; until: number }>();

/** The template's own header file, ready to send, so nobody has to choose it for every message. */
export async function savedHeaderMedia(templateName: string, format: HeaderFileFormat, link: string | null | undefined): Promise<HeaderMedia | null> {
  if (!link || !URL.canParse(link)) return null;
  // The rest of the link is a signature that changes; the path names the file.
  const key = `${templateName} ${new URL(link).pathname}`;
  const saved = savedMedia.get(key);
  if (saved && saved.until > Date.now()) return saved.media;
  const file = await downloadHeaderSample(format, link);
  if (!file) return null;
  const fileName = `${templateName}.${file.mimeType.split('/')[1]}`;
  const up = await uploadMedia(file.body, file.mimeType, fileName);
  if (!up.ok) return null;
  const media = { id: up.mediaId, fileName };
  savedMedia.set(key, { media, until: Date.now() + 7 * 86_400_000 });
  return media;
}

/** The header part of a template message whose header is a file already uploaded to Meta. */
export function headerFileComponent(format: HeaderFileFormat, media: HeaderMedia) {
  const { kind } = HEADER_FILES[format];
  return {
    type: 'header',
    parameters: [{ type: kind, [kind]: { id: media.id, ...(kind === 'document' && media.fileName && { filename: media.fileName }) } }],
  };
}

export function sendMedia(to: string, kind: MediaKind, mediaId: string, caption?: string, fileName?: string): Promise<SendResult> {
  const media: Record<string, string> = { id: mediaId };
  if (caption && kind !== 'audio') media.caption = caption;
  if (kind === 'document' && fileName) media.filename = fileName;
  return sendMessage({ to, type: kind, [kind]: media });
}

/** An incoming file. Meta's link is short-lived and needs the token, so it is fetched at once. */
export async function downloadMedia(mediaId: string): Promise<{ body: Buffer; mimeType: string } | null> {
  const meta = await graph(encodeURIComponent(mediaId));
  if (!meta.ok || typeof meta.data?.url !== 'string') return null;
  try {
    const res = await fetch(meta.data.url, {
      headers: { Authorization: `Bearer ${env.WHATSAPP_META_TOKEN}` },
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) return null;
    const body = Buffer.from(await res.arrayBuffer());
    const mimeType = String(meta.data.mime_type || res.headers.get('content-type') || 'application/octet-stream');
    return { body, mimeType };
  } catch (err) {
    logger.warn({ err }, 'Could not download a WhatsApp file');
    return null;
  }
}

/** Blue ticks on the sender's phone. Best effort. */
export async function markRead(waMessageId: string): Promise<void> {
  await graph(`${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    json: { messaging_product: 'whatsapp', status: 'read', message_id: waMessageId },
  });
}

/* -------------------------------- templates -------------------------------- */

export interface ChatTemplate {
  name: string;
  language: string;
  category: string;
  header: string | null;
  /** The header is a file. A message without its own file takes the one at `headerFileUrl`. */
  headerFile: HeaderFileFormat | null;
  headerFileUrl: string | null;
  body: string;
  footer: string | null;
  /** How many {{n}} the body needs. */
  bodyParams: number;
  /** Index of the link button whose URL ends in {{1}}, if any: the end of the link must be filled. */
  linkButtonIndex: number | null;
  linkButtonUrl: string | null;
  buttons: string[];
  /** false: header variables or a location header, which this inbox cannot fill. */
  supported: boolean;
}

type MetaComponent = { type: string; format?: string; text?: string; example?: { header_handle?: string[] }; buttons?: { type: string; text?: string; url?: string }[] };
type MetaTemplate = { name: string; language: string; status: string; category: string; components?: MetaComponent[] };

const paramCount = (text: string) => {
  const nums = [...text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1]));
  return nums.length ? Math.max(...nums) : 0;
};

/** Approved templates that can open or reopen a chat. OTP (authentication) templates are left out. */
export async function listChatTemplates(): Promise<{ ok: true; templates: ChatTemplate[] } | { ok: false; error: string }> {
  if (!env.WHATSAPP_WABA_ID) return { ok: false, error: 'WHATSAPP_WABA_ID is not set on the server.' };
  const all: MetaTemplate[] = [];
  let after = '';
  do {
    const q = new URLSearchParams({ fields: 'name,language,status,category,components', limit: '100' });
    if (after) q.set('after', after);
    const r = await graph(`${env.WHATSAPP_WABA_ID}/message_templates?${q.toString()}`);
    if (!r.ok) return { ok: false, error: r.error };
    all.push(...((r.data?.data ?? []) as MetaTemplate[]));
    after = r.data?.paging?.next ? (r.data.paging.cursors?.after ?? '') : '';
  } while (after && all.length < 1000);

  const templates: ChatTemplate[] = [];
  for (const t of all) {
    if (t.status !== 'APPROVED' || t.category === 'AUTHENTICATION') continue;
    const comps = t.components ?? [];
    const header = comps.find((c) => c.type === 'HEADER');
    const body = comps.find((c) => c.type === 'BODY')?.text ?? '';
    const buttons = comps.find((c) => c.type === 'BUTTONS')?.buttons ?? [];
    const linkIndex = buttons.findIndex((b) => b.type === 'URL' && /\{\{\s*\d+\s*\}\}/.test(b.url ?? ''));
    const headerText = header?.format === 'TEXT' ? (header.text ?? '') : null;
    templates.push({
      name: t.name,
      language: t.language,
      category: t.category,
      header: headerText,
      headerFile: isHeaderFile(header?.format) ? header.format : null,
      headerFileUrl: (isHeaderFile(header?.format) && header.example?.header_handle?.[0]) || null,
      body,
      footer: comps.find((c) => c.type === 'FOOTER')?.text ?? null,
      bodyParams: paramCount(body),
      linkButtonIndex: linkIndex >= 0 ? linkIndex : null,
      linkButtonUrl: linkIndex >= 0 ? (buttons[linkIndex]?.url ?? null) : null,
      buttons: buttons.map((b) => b.text ?? '').filter(Boolean),
      supported: !header || isHeaderFile(header.format) || (header.format === 'TEXT' && paramCount(headerText ?? '') === 0),
    });
  }
  return { ok: true, templates };
}

export const fillTemplate = (text: string, params: string[]) =>
  text.replace(/\{\{\s*(\d+)\s*\}\}/g, (all, n) => params[Number(n) - 1] ?? all);

/** A template the server knows by name: no lookup of its parts first. `link` ends its first link button. */
export const sendTemplateByName = (to: string, name: string, language: string, body: string[], link?: string): Promise<SendResult> =>
  sendTemplate(to, { name, language, headerFile: null, linkButtonIndex: link === undefined ? null : 0 }, body, link);

export function sendTemplate(to: string, t: Pick<ChatTemplate, 'name' | 'language' | 'headerFile' | 'linkButtonIndex'>, bodyParams: string[], linkParam?: string, media?: HeaderMedia): Promise<SendResult> {
  const components: Record<string, unknown>[] = [];
  if (t.headerFile && media) components.push(headerFileComponent(t.headerFile, media));
  if (bodyParams.length > 0) components.push({ type: 'body', parameters: bodyParams.map((text) => ({ type: 'text', text })) });
  if (t.linkButtonIndex !== null && linkParam) {
    components.push({ type: 'button', sub_type: 'url', index: String(t.linkButtonIndex), parameters: [{ type: 'text', text: linkParam }] });
  }
  return sendMessage({
    // The number has been on more than one messaging account: name ours, or Meta may not find the template.
    ...(env.WHATSAPP_WABA_ID && { messaging_account_id: env.WHATSAPP_WABA_ID }),
    to,
    type: 'template',
    template: { name: t.name, language: { code: t.language }, ...(components.length > 0 && { components }) },
  });
}
