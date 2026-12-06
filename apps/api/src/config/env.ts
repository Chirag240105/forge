import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load monorepo root .env first, then local apps/api/.env if present.
dotenv.config({ path: path.resolve(__dirname, "../../../../.env") });
dotenv.config();

/**
 * Zod schema defining all environment variables required by the Business API.
 * Defaults are provided for local development and automated tests; production
 * deployments must override secrets (JWT_SECRET, INTERNAL_SERVICE_SECRET).
 */
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  MONGODB_URI: z
    .string()
    .min(1)
    .default("mongodb://localhost:27017/?replicaSet=rs0&directConnection=true"),
  MONGODB_DB: z.string().min(1).default("forge"),

  JWT_SECRET: z
    .string()
    .min(16)
    .default("dev-only-jwt-secret-change-in-production-32chars"),
  JWT_EXPIRES_IN: z.string().default("8h"),
  // Shared secret used to authenticate internal requests from the Business API to the AI service.
  INTERNAL_SERVICE_SECRET: z
    .string()
    .min(16)
    .default("dev-only-internal-service-secret-change-me"),

  AWS_REGION: z.string().default(process.env.S3_REGION || "us-east-1"),
  AWS_S3_BUCKET: z.string().default(process.env.S3_BUCKET || process.env.S3_BUCKET_NAME || "forge-documents-hack"),
  S3_REGION: z.string().optional(),
  S3_BUCKET: z.string().optional(),
  S3_BUCKET_NAME: z.string().optional(),
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  AWS_S3_UPLOAD_URL_EXPIRY_SECONDS: z.coerce.number().int().positive().max(3600).default(300),
  AWS_S3_DOWNLOAD_URL_EXPIRY_SECONDS: z.coerce.number().int().positive().max(3600).default(300),
  MAX_UPLOAD_SIZE_BYTES: z.coerce.number().int().positive().default(25 * 1024 * 1024),

  AI_SERVICE_URL: z.string().default("http://localhost:8000"),
  AI_SERVICE_TIMEOUT_MS: z.coerce.number().int().positive().default(60000),

  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(200),
});

export type Env = z.infer<typeof envSchema>;

let cachedEnv: Env | null = null;

/**
 * Parses and caches validated environment configuration on first access so
 * misconfigured deployments fail fast at startup.
 */
export function getEnv(): Env {
  if (cachedEnv) {
    return cachedEnv;
  }
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration: ${parsed.error.message}`);
  }
  cachedEnv = parsed.data;
  return cachedEnv;
}

/** Clears the cached environment object (used by tests that mutate process.env). */
export function resetEnvCache(): void {
  cachedEnv = null;
}
