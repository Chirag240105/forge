import { Db, MongoClient } from "mongodb";
import { getEnv } from "../config/env.js";
import { logger } from "../common/utils/logger.js";

let client: MongoClient | null = null;
let database: Db | null = null;

/**
 * Establishes and caches the singleton MongoDB connection pool.
 * Accepts optional overrides for integration tests running against mongodb-memory-server.
 */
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

/** Returns the active Db handle or throws if connectToDatabase() has not been called. */
export function getDb(): Db {
  if (!database) {
    throw new Error("Database not initialized. Call connectToDatabase() first.");
  }
  return database;
}

/** Returns the active MongoClient handle (useful for multi-document transactions). */
export function getMongoClient(): MongoClient {
  if (!client) {
    throw new Error("MongoClient not initialized. Call connectToDatabase() first.");
  }
  return client;
}

/** Gracefully closes the MongoDB connection pool during server shutdown or test teardown. */
export async function disconnectFromDatabase(): Promise<void> {
  if (client) {
    await client.close();
    client = null;
    database = null;
    logger.info("Disconnected from MongoDB");
  }
}

/** Executes a lightweight ping command for the /health readiness endpoint. */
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
