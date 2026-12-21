import mongoose, { type ClientSession } from 'mongoose';
import { env } from '../config/env';
import { logger } from './logger';

mongoose.set('strictQuery', true);

export async function connectDb(uri: string = env.MONGODB_URI): Promise<void> {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
  // Make sure unique indexes exist before the first request relies on them.
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  logger.info('MongoDB connected');
}

export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
}

/**
 * Runs `fn` in a MongoDB transaction, retrying on transient errors.
 * `fn` may run more than once, so keep side effects (SMS, push) outside it.
 */
export function withTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  return mongoose.connection.transaction(fn);
}
