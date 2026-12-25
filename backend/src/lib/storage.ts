import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { Readable } from 'node:stream';
import { env } from '../config/env';
import { AppError } from './errors';
import { logger } from './logger';

/**
 * Private object storage for uploaded files (hostel photos). Works with AWS S3 and with
 * S3-compatible services such as DigitalOcean Spaces. Files are never public: the API reads
 * them back and streams them to signed-in users.
 */
let client: S3Client | null = null;

export function isStorageConfigured(): boolean {
  return Boolean(env.STORAGE_BUCKET && env.STORAGE_ACCESS_KEY_ID && env.STORAGE_SECRET_ACCESS_KEY);
}

function getClient(): { s3: S3Client; bucket: string } {
  if (!isStorageConfigured() || !env.STORAGE_BUCKET || !env.STORAGE_ACCESS_KEY_ID || !env.STORAGE_SECRET_ACCESS_KEY) {
    throw new AppError(503, 'STORAGE_NOT_CONFIGURED', 'Photo upload is not set up on this server yet.');
  }
  client ??= new S3Client({
    region: env.STORAGE_REGION,
    ...(env.STORAGE_ENDPOINT ? { endpoint: env.STORAGE_ENDPOINT } : {}),
    credentials: { accessKeyId: env.STORAGE_ACCESS_KEY_ID, secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY },
  });
  return { s3: client, bucket: env.STORAGE_BUCKET };
}

/** "hostels/<id>/<file>" -> "atlease/hostels/<id>/<file>" */
export const storageKey = (path: string) => `${env.STORAGE_PREFIX.replace(/\/+$/, '')}/${path}`;

export async function putObject(key: string, body: Buffer, contentType: string): Promise<void> {
  const { s3, bucket } = getClient();
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }));
}

/** `range` is an HTTP Range header ("bytes=0-1023"); the reply then says which bytes came back. */
export async function getObject(
  key: string,
  range?: string,
): Promise<{ body: Readable; contentType: string | undefined; size: number | undefined; contentRange?: string | undefined }> {
  const { s3, bucket } = getClient();
  const out = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key, ...(range ? { Range: range } : {}) }));
  if (!out.Body) throw new AppError(404, 'NOT_FOUND', 'Photo not found');
  return { body: out.Body as Readable, contentType: out.ContentType, size: out.ContentLength, contentRange: out.ContentRange };
}

/** Best effort: a file left behind costs a little storage, never a failed request. */
export async function deleteObject(key: string): Promise<void> {
  try {
    const { s3, bucket } = getClient();
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  } catch (err) {
    logger.warn({ err, key }, 'Could not delete a stored file');
  }
}

/** What the routes use. One object, so tests can swap in an in-memory bucket with vi.spyOn. */
export const storage = {
  isConfigured: isStorageConfigured,
  put: putObject,
  get: getObject,
  delete: deleteObject,
};

/** An image (see sniffImageType) or a PDF, by its first bytes. */
export function sniffDocumentType(buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf' | null {
  if (buf.length >= 5 && buf.toString('ascii', 0, 5) === '%PDF-') return 'application/pdf';
  return sniffImageType(buf);
}

/** Checks the first bytes, so a file named .jpg that is not an image is refused. */
export function sniffImageType(buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
