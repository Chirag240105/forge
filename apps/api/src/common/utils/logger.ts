import pino from "pino";
import { getEnv } from "../../config/env.js";

export function createLogger() {
  const env = getEnv();
  return pino({
    level: env.NODE_ENV === "test" ? "silent" : env.LOG_LEVEL,
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers['x-internal-token']",
        "*.password",
        "*.passwordHash",
        "*.token",
        "*.secret",
        "*.apiKey",
        "*.accessKeyId",
        "*.secretAccessKey",
      ],
      censor: "[REDACTED]",
    },
  });
}

export const logger = createLogger();
