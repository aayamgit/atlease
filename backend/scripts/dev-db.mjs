// Local development database: a single-node MongoDB replica set (transactions need one).
// Data is kept in backend/.data/mongo between runs. Uses port 27018 so it does not clash
// with a MongoDB service already running on 27017.
//
//   npm run db        then set MONGODB_URI=mongodb://127.0.0.1:27018/atlease?replicaSet=atlease-dev
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const dbPath = fileURLToPath(new URL('../.data/mongo', import.meta.url));
mkdirSync(dbPath, { recursive: true });

const replSet = await MongoMemoryReplSet.create({
  replSet: { name: 'atlease-dev', count: 1, storageEngine: 'wiredTiger' },
  instanceOpts: [{ port: 27018, dbPath }],
});
console.log(`MongoDB ready: ${replSet.getUri('atlease')}`);
console.log('Press Ctrl+C to stop.');

const stop = async () => {
  await replSet.stop({ doCleanup: false });
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
