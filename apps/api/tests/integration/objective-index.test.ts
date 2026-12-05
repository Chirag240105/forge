import { ObjectId } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectToDatabase, disconnectFromDatabase, getDb } from "../../src/database/connection.js";
import { ensureDatabaseIndexes } from "../../src/database/indexes/ensure-indexes.js";

let mongod: MongoMemoryServer;

beforeAll(async () => {
  process.env.NODE_ENV = "test";
  mongod = await MongoMemoryServer.create();
  const db = await connectToDatabase(mongod.getUri(), "forge_index_test");
  // The index an existing database already has.
  await db.collection("objectives").createIndex(
    { organizationId: 1, idempotencyKey: 1 },
    { unique: true, sparse: true, name: "uniq_obj_org_idempotency" },
  );
  await ensureDatabaseIndexes(db);
  await ensureDatabaseIndexes(db); // every startup runs this again
});

afterAll(async () => {
  await disconnectFromDatabase();
  await mongod.stop();
});

describe("objective idempotency index", () => {
  it("allows many objectives without a key and still rejects a repeated key", async () => {
    const objectives = getDb().collection("objectives");
    const organizationId = new ObjectId();

    await objectives.insertOne({ organizationId });
    await objectives.insertOne({ organizationId });

    await objectives.insertOne({ organizationId, idempotencyKey: "a" });
    await expect(objectives.insertOne({ organizationId, idempotencyKey: "a" })).rejects.toThrow(/duplicate key/);
  });
});
