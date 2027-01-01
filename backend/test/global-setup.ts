import { MongoMemoryReplSet } from 'mongodb-memory-server';

let replSet: MongoMemoryReplSet | undefined;

/** One in-memory replica set for the whole run (transactions need a replica set). */
export async function setup(): Promise<void> {
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
    // The default of 10 seconds is too short on a busy PC.
    instanceOpts: [{ launchTimeout: 60_000 }],
  });
  process.env.MONGODB_URI = replSet.getUri('atlease_test');
}

export async function teardown(): Promise<void> {
  await replSet?.stop();
}
