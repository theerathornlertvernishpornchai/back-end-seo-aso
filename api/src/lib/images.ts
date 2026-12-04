import { mkdir, writeFile, access } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import sharp from "sharp";
import { sha256Hex } from "./text.js";

/** ชั้นจัดเก็บรูป — ตอนนี้เป็นดิสก์ในเครื่อง ย้ายไป S3 ได้ทีหลังโดยไม่แตะจุดเรียกใช้ */
export interface ImageStorage {
  put(key: string, data: Buffer): Promise<void>;
  exists(key: string): Promise<boolean>;
  openRead(key: string): Readable;
}

export class LocalImageStorage implements ImageStorage {
  private readonly root: string;

  constructor(dir: string) {
    this.root = resolve(dir);
  }

  private path(key: string): string {
    if (!/^[a-f0-9]{64}\.webp$/.test(key)) throw new Error("invalid storage key");
    return join(this.root, key);
  }

  async put(key: string, data: Buffer): Promise<void> {
    await mkdir(this.root, { recursive: true });
    await writeFile(this.path(key), data);
  }

  async exists(key: string): Promise<boolean> {
    try {
      await access(this.path(key));
      return true;
    } catch {
      return false;
    }
  }

  openRead(key: string): Readable {
    return createReadStream(this.path(key));
  }
}

const ALLOWED_FORMATS = new Set(["jpeg", "png", "webp"]);
const FETCH_TIMEOUT_MS = 15_000;

/** กัน SSRF แบบพื้นฐาน: รับเฉพาะ http(s) และไม่ดึงจาก localhost / IP ภายใน */
export function isSafeRemoteUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost")) return false;
  if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.)/.test(host)) return false;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return false;
  if (host.includes(":") && (host === "::1" || /^(fc|fd|fe80)/.test(host))) return false;
  return true;
}

export interface StoredImage {
  storageKey: string;
  sourceUrl: string;
  mime: string;
  bytes: number;
  width: number;
  height: number;
}

export interface ImageFailure {
  sourceUrl: string;
  reason: string;
}

/**
 * แยกรูปที่ดาวน์โหลดมาแล้วออกเป็นรูปที่จะผูกเข้า story กับรูปที่ซ้ำ
 * ซ้ำ = storageKey เดิมมีอยู่แล้วใน story หรือซ้ำกันเองในชุดเดียวกัน (เนื้อไฟล์เดียวกันจากคนละ URL)
 */
export function splitNewImages(
  stored: StoredImage[],
  existingStorageKeys: Iterable<string>,
): { fresh: StoredImage[]; duplicates: StoredImage[] } {
  const seen = new Set(existingStorageKeys);
  const fresh: StoredImage[] = [];
  const duplicates: StoredImage[] = [];
  for (const img of stored) {
    if (seen.has(img.storageKey)) {
      duplicates.push(img);
    } else {
      seen.add(img.storageKey);
      fresh.push(img);
    }
  }
  return { fresh, duplicates };
}

/**
 * ดาวน์โหลดรูป ตรวจชนิดจากเนื้อไฟล์จริง (ไม่เชื่อ header) จำกัดขนาด แล้วแปลงเป็น webp
 * คืนรายการที่สำเร็จและรายการที่ข้ามพร้อมเหตุผล
 */
export async function fetchAndStoreImages(
  urls: string[],
  storage: ImageStorage,
  maxBytes: number,
): Promise<{ stored: StoredImage[]; failed: ImageFailure[] }> {
  const stored: StoredImage[] = [];
  const failed: ImageFailure[] = [];

  for (const sourceUrl of urls) {
    if (!isSafeRemoteUrl(sourceUrl)) {
      failed.push({ sourceUrl, reason: "unsafe or invalid url" });
      continue;
    }
    try {
      const res = await fetch(sourceUrl, {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        redirect: "follow",
        headers: { accept: "image/jpeg,image/png,image/webp" },
      });
      if (!res.ok) {
        failed.push({ sourceUrl, reason: `http ${res.status}` });
        continue;
      }
      const declared = Number(res.headers.get("content-length") ?? "0");
      if (declared > maxBytes) {
        failed.push({ sourceUrl, reason: "file too large" });
        continue;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > maxBytes) {
        failed.push({ sourceUrl, reason: "file too large" });
        continue;
      }

      const meta = await sharp(buf, { failOn: "error" }).metadata();
      if (!meta.format || !ALLOWED_FORMATS.has(meta.format)) {
        failed.push({ sourceUrl, reason: `unsupported format: ${meta.format ?? "unknown"}` });
        continue;
      }

      const webp = await sharp(buf, { failOn: "error" }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
      const storageKey = `${sha256Hex(webp.data)}.webp`;
      if (!(await storage.exists(storageKey))) {
        await storage.put(storageKey, webp.data);
      }
      stored.push({
        storageKey,
        sourceUrl,
        mime: "image/webp",
        bytes: webp.data.length,
        width: webp.info.width,
        height: webp.info.height,
      });
    } catch (err) {
      failed.push({ sourceUrl, reason: err instanceof Error ? err.message : "download failed" });
    }
  }
  return { stored, failed };
}
