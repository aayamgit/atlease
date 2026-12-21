import { Types } from 'mongoose';
import { notFound } from './errors';

const OBJECT_ID = /^[a-f\d]{24}$/i;

export function isObjectIdString(value: unknown): value is string {
  return typeof value === 'string' && OBJECT_ID.test(value);
}

export function toObjectId(value: string | Types.ObjectId): Types.ObjectId {
  return typeof value === 'string' ? new Types.ObjectId(value) : value;
}

/** Validates an id from the URL; a malformed id is reported as "not found". */
export function idParam(value: string | string[] | undefined, what: string): string {
  if (!isObjectIdString(value)) throw notFound(what);
  return value;
}

export function isDuplicateKeyError(err: unknown): err is { code: 11000; keyPattern?: Record<string, unknown> } {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 11000;
}

export const idOf = (value: { _id: Types.ObjectId } | Types.ObjectId | string): string =>
  typeof value === 'string' ? value : value instanceof Types.ObjectId ? value.toHexString() : value._id.toHexString();
