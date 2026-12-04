import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * เข้ารหัสความลับที่ต้องเก็บใน DB (เช่น SSH private key ของเซิร์ฟเวอร์ปลายทาง) ด้วย AES-256-GCM
 * รูปแบบ: v1:<iv base64>:<tag base64>:<ciphertext base64>
 * กุญแจมาจาก env DEPLOY_SECRET_KEY (base64 ของ 32 ไบต์) จึงไม่อยู่ใน DB หรือ git
 */
const PREFIX = "v1";

export function parseSecretKey(raw: string | undefined): Buffer {
  if (!raw) throw new Error("DEPLOY_SECRET_KEY is not set");
  const key = Buffer.from(raw.trim(), "base64");
  if (key.length !== 32) throw new Error("DEPLOY_SECRET_KEY must be base64 of exactly 32 bytes");
  return key;
}

export function encryptSecret(plain: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [PREFIX, iv.toString("base64"), tag.toString("base64"), ct.toString("base64")].join(":");
}

export function decryptSecret(payload: string, key: Buffer): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== PREFIX) throw new Error("unsupported secret format");
  const [, iv, tag, ct] = parts as [string, string, string, string];
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64")), decipher.final()]).toString("utf8");
}
