import type { ErrorRequestHandler } from 'express';
import mongoose from 'mongoose';
import { AppError } from '../lib/errors';
import { isDuplicateKeyError } from '../lib/ids';
import { logger } from '../lib/logger';

const body = (code: string, message: string, details?: unknown) => ({
  error: { code, message, ...(details === undefined ? {} : { details }) },
});

/** Turns every error into `{ error: { code, message, details? } }`. Internal details are never sent to clients. */
export const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  if (err instanceof AppError) {
    res.status(err.status).json(body(err.code, err.message, err.details));
    return;
  }
  if (isDuplicateKeyError(err)) {
    res.status(409).json(body('DUPLICATE', 'This record already exists'));
    return;
  }
  if (err instanceof mongoose.Error.CastError) {
    res.status(400).json(body('INVALID_ID', `Invalid ${err.path}`));
    return;
  }
  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.values(err.errors).map((e) => ({ path: e.path, message: e.message }));
    res.status(400).json(body('VALIDATION_ERROR', details[0]?.message ?? 'Invalid input', details));
    return;
  }
  const type = typeof err === 'object' && err !== null ? (err as { type?: unknown }).type : undefined;
  if (type === 'entity.parse.failed') {
    res.status(400).json(body('INVALID_JSON', 'The request body is not valid JSON'));
    return;
  }
  if (type === 'entity.too.large') {
    res.status(413).json(body('PAYLOAD_TOO_LARGE', 'The request body is too large'));
    return;
  }

  (req.log ?? logger).error({ err }, 'Unhandled error');
  res.status(500).json(body('INTERNAL_ERROR', 'Something went wrong. Please try again.'));
};
