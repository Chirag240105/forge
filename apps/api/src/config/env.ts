import "dotenv/config";
import { z } from "zod";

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
  INTERNAL_SERVICE_SECRET: z
    .string()
    .min(16)
    .default("dev-only-internal-service-secret-change-me"),

  STORAGE_MODE: z.enum(["s3", "mock"]).default("s3"),
  S3_ENDPOINT: z.string().default("http://localhost:8333"),
  S3_REGION: z.string().default("us-east-1"),
  S3_BUCKET: z.string().default("forge-local"),
  S3_ACCESS_KEY_ID: z.string().default("local"),
  S3_SECRET_ACCESS_KEY: z.string().default("local"),
  S3_FORCE_PATH_STYLE: z
    .string()
    .transform((v) => v !== "false")
    .default("true"),
  MAX_UPLOAD_SIZE_BYTES: z.coerce.number().int().positive().default(25 * 1024 * 1024),

  AI_SERVICE_URL: z.string().default("http://localhost:8000"),
  AI_SERVICE_TIMEOUT_MS: z.coerce.number().int().positive().default(60000),

  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(200),
});

export type Env = z.infer<typeof envSchema>;

let cachedEnv: Env | null = null;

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

export function resetEnvCache(): void {
  cachedEnv = null;
}
