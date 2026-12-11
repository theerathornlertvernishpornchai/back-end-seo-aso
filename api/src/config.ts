import "dotenv/config";
import { dirname, join, resolve } from "node:path";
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
  // ---- Server Deploy (ไม่ตั้ง = ปิดฟีเจอร์ส่วนที่ต้องใช้ความลับ) ----
  /** กุญแจเข้ารหัส SSH key ของเซิร์ฟเวอร์ปลายทาง: base64 ของ 32 ไบต์ (openssl rand -base64 32) */
  DEPLOY_SECRET_KEY: z.string().optional(),
  /** Cloudflare API token สิทธิ์ Zone:Read + DNS:Edit เท่านั้น */
  CLOUDFLARE_API_TOKEN: z.string().optional(),
  DEPLOY_MAX_BYTES: z.coerce.number().int().positive().default(100 * 1024 * 1024),
  DEPLOY_MAX_UNPACKED_BYTES: z.coerce.number().int().positive().default(500 * 1024 * 1024),
  DEPLOY_MAX_FILES: z.coerce.number().int().positive().default(20_000),
  DEPLOY_TMP_DIR: z.string().optional(),
  // ---- Games (zip ของเกมที่ build แล้ว) ----
  /** ที่เก็บ zip ของเกม; ไม่ตั้ง = โฟลเดอร์ "games" ข้างๆ STORAGE_DIR */
  GAME_STORAGE_DIR: z.string().optional(),
  GAME_MAX_BYTES: z.coerce.number().int().positive().default(50 * 1024 * 1024),
  GAME_MAX_UNPACKED_BYTES: z.coerce.number().int().positive().default(200 * 1024 * 1024),
  GAME_MAX_FILES: z.coerce.number().int().positive().default(5_000),
});

export type Env = z.infer<typeof envSchema> & {
  webhookAllowedDomains: string[];
  gameStorageDir: string;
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
    gameStorageDir: data.GAME_STORAGE_DIR ?? join(dirname(resolve(data.STORAGE_DIR)), "games"),
    webhookAllowedDomains: data.WEBHOOK_ALLOWED_DOMAINS.split(",")
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean),
  };
}
