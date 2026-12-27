/**
 * Short-lived signed links straight to this API for chat files. The admin panel's proxy (Vercel)
 * caps bodies at a few MB, while WhatsApp allows 16 MB videos and 100 MB documents, so the browser
 * fetches and uploads files here directly. The signature is the key: no cookie or token is needed.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../../config/env';

const key = createHash('sha256').update(`${env.JWT_SECRET}:whatsapp-chat-files`).digest();
const HOUR = 3600;

const sign = (text: string) => createHmac('sha256', key).update(text).digest('base64url');

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export const linksAvailable = () => Boolean(env.PUBLIC_API_URL);
const base = () => `${(env.PUBLIC_API_URL ?? '').replace(/\/+$/, '')}/v1/public/whatsapp`;
const now = () => Math.floor(Date.now() / 1000);

/**
 * A link to view one message's file. The expiry is rounded to the hour, so the link stays the same
 * between polls and the browser keeps its cached copy. Valid for one to two hours.
 */
export function mediaLink(messageId: string): string | null {
  if (!linksAvailable()) return null;
  const exp = (Math.floor(now() / HOUR) + 2) * HOUR;
  return `${base()}/media/${messageId}?exp=${exp}&sig=${sign(`media:${messageId}:${exp}`)}`;
}

export function validMediaLink(messageId: string, exp: unknown, sig: unknown): boolean {
  const e = Number(exp);
  return Number.isInteger(e) && e > now() && typeof sig === 'string' && same(sig, sign(`media:${messageId}:${e}`));
}

/** A link to upload one file to one chat, for 10 minutes, on behalf of `userId`. */
export function uploadLink(chatId: string, userId: string): string | null {
  if (!linksAvailable()) return null;
  const exp = now() + 600;
  return `${base()}/upload/${chatId}?uid=${userId}&exp=${exp}&sig=${sign(`upload:${chatId}:${userId}:${exp}`)}`;
}

/** A file for a template's header: `sample` is what Meta reviews, `send` goes out in a message. */
export type TemplateFileUse = 'sample' | 'send';

/** A link to hand Meta one template file, for 10 minutes. */
export function templateFileLink(use: TemplateFileUse): string | null {
  if (!linksAvailable()) return null;
  const exp = now() + 600;
  return `${base()}/template-file/${use}?exp=${exp}&sig=${sign(`template-file:${use}:${exp}`)}`;
}

export function validTemplateFileLink(use: string, exp: unknown, sig: unknown): use is TemplateFileUse {
  const e = Number(exp);
  return (use === 'sample' || use === 'send') && Number.isInteger(e) && e > now() && typeof sig === 'string' && same(sig, sign(`template-file:${use}:${e}`));
}

export function validUploadLink(chatId: string, userId: unknown, exp: unknown, sig: unknown): boolean {
  const e = Number(exp);
  return (
    typeof userId === 'string' &&
    Number.isInteger(e) &&
    e > now() &&
    typeof sig === 'string' &&
    same(sig, sign(`upload:${chatId}:${userId}:${e}`))
  );
}
