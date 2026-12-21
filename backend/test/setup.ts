import mongoose from 'mongoose';
import { afterAll, beforeAll } from 'vitest';
import '../src/app';
import { connectDb } from '../src/lib/db';

beforeAll(async () => {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI was not set by the global setup');
  await connectDb(uri);
  // Each test file starts empty. Delete documents rather than dropping, so indexes stay.
  await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
});

afterAll(async () => {
  await mongoose.disconnect();
});
