import { MongoMemoryReplSet } from 'mongodb-memory-server';

// Replica set di un nodo: serve per le transazioni degli ordini (Atlas è sempre un replica set).
let mongod: MongoMemoryReplSet | undefined;

export async function setup() {
  mongod = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  process.env.MONGODB_URI = mongod.getUri(); // ereditata dai worker dei test
}

export async function teardown() {
  await mongod?.stop();
}
