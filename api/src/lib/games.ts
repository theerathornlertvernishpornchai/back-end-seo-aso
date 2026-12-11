import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, copyFile, mkdir, rename, rm, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Readable } from "node:stream";
import { ArchiveError, normalizeArchivePath, planArchive, type ArchiveEntryInfo, type ArchiveLimits } from "./deploy/validate.js";

export const GAME_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const SHA_RE = /^[a-f0-9]{64}$/;

export function sha256OfFile(path: string): Promise<string> {
  return new Promise((resolveHash, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(path);
    stream.on("error", reject);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolveHash(hash.digest("hex")));
  });
}

/** ที่เก็บ zip ของเกม (ชื่อไฟล์ = <sha256>.zip จึงอัปซ้ำเนื้อเดิมไม่กินที่เพิ่ม) */
export class LocalGameStorage {
  private readonly root: string;

  constructor(dir: string) {
    this.root = resolve(dir);
  }

  private path(sha256: string): string {
    if (!SHA_RE.test(sha256)) throw new Error("invalid storage key");
    return join(this.root, `${sha256}.zip`);
  }

  async exists(sha256: string): Promise<boolean> {
    try {
      await access(this.path(sha256));
      return true;
    } catch {
      return false;
    }
  }

  /** คัดลอกไฟล์เข้าที่เก็บแบบ atomic (เขียนไฟล์ชั่วคราวแล้ว rename) */
  async putFile(sha256: string, source: string): Promise<void> {
    if (await this.exists(sha256)) return;
    await mkdir(this.root, { recursive: true });
    const final = this.path(sha256);
    const tmp = `${final}.${process.pid}.${Date.now()}.tmp`;
    try {
      await copyFile(source, tmp);
      await rename(tmp, final);
    } finally {
      await rm(tmp, { force: true }).catch(() => undefined);
    }
  }

  openRead(sha256: string): Readable {
    return createReadStream(this.path(sha256));
  }

  async size(sha256: string): Promise<number> {
    return (await stat(this.path(sha256))).size;
  }

  async remove(sha256: string): Promise<void> {
    await rm(this.path(sha256), { force: true });
  }
}

export interface GamePlan {
  fileCount: number;
  unpackedBytes: number;
  rootPrefix: string;
}

/**
 * ตรวจ zip ของเกมก่อนเก็บ: ใช้กติกาเดียวกับไซต์ static (ต้องมี index.html, ไม่มี .env/.git, พาธปลอดภัย)
 * และห้ามมี node_modules (มักแปลว่าอัปโฟลเดอร์ต้นฉบับแทนที่จะเป็นผล build)
 * ไม่แตะไฟล์ — คืนแค่ข้อมูลสรุป รวมถึงโฟลเดอร์ห่อชั้นนอกที่ผู้ใช้ปลายทางต้องรู้ตอนแตก zip
 */
export function planGameArchive(entries: ArchiveEntryInfo[], limits: ArchiveLimits): GamePlan {
  const plan = planArchive(entries, "static", limits);
  const offender = plan.files.find((f) => f.dest.split("/").includes("node_modules"));
  if (offender) {
    throw new ArchiveError("forbidden_file", `node_modules is not allowed in a game bundle: ${offender.dest}`);
  }
  const first = plan.files[0]!;
  const sourcePath = normalizeArchivePath(first.source) ?? first.dest;
  const rootPrefix = sourcePath.slice(0, sourcePath.length - first.dest.length);
  return { fileCount: plan.files.length, unpackedBytes: plan.totalBytes, rootPrefix };
}

// ---------- DTO สำหรับ consumer / แอดมิน ----------

export interface GameVersionRow {
  id: number;
  version: number;
  sha256: string;
  bytes: number;
  fileCount: number;
  unpackedBytes: number;
  rootPrefix: string;
  notes: string | null;
  createdAt: Date;
}

export interface GameRow {
  id: number;
  slug: string;
  title: string;
  description: string | null;
  tags: unknown;
  status: "draft" | "published";
  activeVersionId: number | null;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  category: { code: string; name: string };
}

export function toVersionDto(v: GameVersionRow) {
  return {
    id: v.id,
    version: v.version,
    sha256: v.sha256,
    bytes: v.bytes,
    file_count: v.fileCount,
    unpacked_bytes: v.unpackedBytes,
    root_prefix: v.rootPrefix,
    entry: "index.html",
    notes: v.notes,
    created_at: v.createdAt.toISOString(),
  };
}

function tagsOf(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((t): t is string => typeof t === "string") : [];
}

/** รูปที่ consumer เห็น: เฉพาะเวอร์ชันที่เปิดใช้อยู่ ไม่เผยเวอร์ชันอื่นหรือข้อมูลผู้อัป */
export function toConsumerGameDto(game: GameRow, active: GameVersionRow, baseUrl: string) {
  const base = baseUrl.replace(/\/+$/, "");
  return {
    id: game.id,
    slug: game.slug,
    title: game.title,
    description: game.description,
    category: game.category,
    tags: tagsOf(game.tags),
    published_at: game.publishedAt?.toISOString() ?? null,
    updated_at: game.updatedAt.toISOString(),
    version: {
      version: active.version,
      sha256: active.sha256,
      bytes: active.bytes,
      file_count: active.fileCount,
      unpacked_bytes: active.unpackedBytes,
      root_prefix: active.rootPrefix,
      entry: "index.html",
      created_at: active.createdAt.toISOString(),
    },
    bundle_url: `${base}/v1/games/${game.slug}/bundle`,
  };
}

export function toAdminGameDto(game: GameRow, versions: GameVersionRow[]) {
  return {
    id: game.id,
    slug: game.slug,
    title: game.title,
    description: game.description,
    category: game.category,
    tags: tagsOf(game.tags),
    status: game.status,
    active_version_id: game.activeVersionId,
    published_at: game.publishedAt?.toISOString() ?? null,
    created_at: game.createdAt.toISOString(),
    updated_at: game.updatedAt.toISOString(),
    versions: [...versions].sort((a, b) => b.version - a.version).map(toVersionDto),
  };
}
