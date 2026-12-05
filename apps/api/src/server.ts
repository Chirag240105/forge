import { getEnv } from "./config/env.js";
import { logger } from "./common/utils/logger.js";
import { connectToDatabase, disconnectFromDatabase } from "./database/connection.js";
import { ensureDatabaseIndexes } from "./database/indexes/ensure-indexes.js";
import { createApp } from "./app.js";

/**
 * Application entrypoint: connects to MongoDB, ensures all required indexes exist,
 * starts the HTTP server, and registers SIGINT/SIGTERM graceful shutdown handlers.
 */
async function start() {
  const env = getEnv();
  const db = await connectToDatabase();
  await ensureDatabaseIndexes(db);

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, "Forge Business API listening");
  });

  const shutdown = async () => {
    logger.info("Shutting down Forge Business API...");
    server.close(async () => {
      await disconnectFromDatabase();
      process.exit(0);
    });
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

start().catch((err) => {
  logger.error({ err }, "Failed to start Forge Business API");
  process.exit(1);
});
