import { Db, MongoClient } from "mongodb";
import { getEnv } from "../config/env.js";
import { logger } from "../common/utils/logger.js";

let client: MongoClient | null = null;
let database: Db | null = null;

export async function connectToDatabase(uriOverride?: string, dbNameOverride?: string): Promise<Db> {
  if (database) {
    return database;
  }

  const env = getEnv();
  const uri = uriOverride ?? env.MONGODB_URI;
  const dbName = dbNameOverride ?? env.MONGODB_DB;

  client = new MongoClient(uri, {
    maxPoolSize: 20,
    minPoolSize: 2,
    serverSelectionTimeoutMS: 5000,
  });

  await client.connect();
  database = client.db(dbName);
  logger.info({ dbName }, "Connected to MongoDB");
  return database;
}

export function getDb(): Db {
  if (!database) {
    throw new Error("Database not initialized. Call connectToDatabase() first.");
  }
  return database;
}

export function getMongoClient(): MongoClient {
  if (!client) {
    throw new Error("MongoClient not initialized. Call connectToDatabase() first.");
  }
  return client;
}

export async function disconnectFromDatabase(): Promise<void> {
  if (client) {
    await client.close();
    client = null;
    database = null;
    logger.info("Disconnected from MongoDB");
  }
}

export async function pingDatabase(): Promise<boolean> {
  if (!database) {
    return false;
  }
  try {
    await database.command({ ping: 1 });
    return true;
  } catch {
    return false;
  }
}
