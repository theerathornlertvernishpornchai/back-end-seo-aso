import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default("127.0.0.1"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  STORAGE_DIR: z.string().default("./storage/images"),
  PUBLIC_BASE_URL: z.string().url().default("http://127.0.0.1:3000"),
  IMAGE_MAX_BYTES: z.coerce.number().int().positive().default(5 * 1024 * 1024),
  WEBHOOK_ALLOWED_DOMAINS: z.string().default(""),
  WEBHOOK_DISPATCH_INTERVAL_MS: z.coerce.number().int().positive().default(5000),
  WEBHOOK_DISPATCH_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
});

export type Env = z.infer<typeof envSchema> & {
  webhookAllowedDomains: string[];
};

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  const data = parsed.data;
  return {
    ...data,
    webhookAllowedDomains: data.WEBHOOK_ALLOWED_DOMAINS.split(",")
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean),
  };
}
