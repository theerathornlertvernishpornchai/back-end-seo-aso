/**
 * ตรวจข้อมูลนำเข้าของระบบ deploy — ฟังก์ชันล้วน ไม่แตะ DB/เครือข่าย
 * ทุกค่าที่จะไปอยู่ในคำสั่งหรือพาธบนเซิร์ฟเวอร์ปลายทางต้องผ่านตัวตรวจในไฟล์นี้ก่อน
 */

import { domainToASCII } from "node:url";

export type DeployKindName = "static" | "spa" | "nextjs";

/** ชื่อไซต์ = ชื่อโฟลเดอร์/ชื่อ service บนเซิร์ฟเวอร์ จึงจำกัดเป็นตัวพิมพ์เล็ก ตัวเลข และ - เท่านั้น */
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const RELEASE_RE = /^[0-9]{14}$/;
const DOMAIN_LABEL_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const HOST_RE = /^[A-Za-z0-9]([A-Za-z0-9.-]{0,253}[A-Za-z0-9])?$/;

export function isValidSlug(value: string): boolean {
  return SLUG_RE.test(value);
}

export function isValidHost(value: string): boolean {
  return HOST_RE.test(value) && !value.includes("..");
}

/**
 * แปลง hostname (รวมโดเมนภาษาไทย/IDN) เป็น ASCII (Punycode)
 * คืนสตริงว่างถ้าแปลงไม่ได้
 */
export function toAsciiHost(raw: string): string {
  const trimmed = raw.trim().replace(/\.$/, "");
  if (trimmed.length === 0) return "";
  // ห้ามมีช่องว่าง / path / query — domainToASCII รับเฉพาะ hostname
  if (/[\s/\\?#@:[\]]/.test(trimmed)) return "";
  try {
    return domainToASCII(trimmed);
  } catch {
    return "";
  }
}

/**
 * คืนโดเมน ASCII ตัวพิมพ์เล็ก (Punycode สำหรับ IDN) หรือ null ถ้ารูปแบบไม่ถูกต้อง
 * ต้องมีอย่างน้อยสอง label — รองรับโดเมนภาษาไทย เช่น แม่น้ำหนึ่ง.com
 */
export function normalizeDomain(raw: string): string | null {
  const ascii = toAsciiHost(raw);
  if (!ascii || ascii.length > 253) return null;
  const labels = ascii.split(".");
  if (labels.length < 2) return null;
  if (!labels.every((l) => DOMAIN_LABEL_RE.test(l))) return null;
  return ascii;
}

/** โดเมนต้องเป็น zone เอง หรือซับโดเมนของ zone (เทียบหลังแปลงเป็น ASCII ทั้งสองฝั่ง) */
export function domainInZone(domain: string, zoneName: string): boolean {
  const d = normalizeDomain(domain) ?? toAsciiHost(domain).toLowerCase();
  const z = normalizeDomain(zoneName) ?? toAsciiHost(zoneName).toLowerCase();
  if (!d || !z) return false;
  return d === z || d.endsWith(`.${z}`);
}

/** release id = เวลา UTC แบบ YYYYMMDDHHmmss (เรียงตามเวลาได้) */
export function newReleaseId(now: Date = new Date()): string {
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return (
    p(now.getUTCFullYear(), 4) +
    p(now.getUTCMonth() + 1) +
    p(now.getUTCDate()) +
    p(now.getUTCHours()) +
    p(now.getUTCMinutes()) +
    p(now.getUTCSeconds())
  );
}

/** เลือก port ว่างตัวแรกในช่วง [start, end] ที่ยังไม่มีไซต์ใช้ คืน null ถ้าเต็ม */
export function allocatePort(used: Iterable<number>, start: number, end: number): number | null {
  const taken = new Set(used);
  for (let p = start; p <= end; p++) {
    if (!taken.has(p)) return p;
  }
  return null;
}

// ---------- ตรวจไฟล์ใน archive ----------

export class ArchiveError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface ArchiveEntryInfo {
  name: string;
  size: number;
  isDirectory: boolean;
  isSymlink: boolean;
}

export interface ArchiveLimits {
  maxFiles: number;
  maxUnpackedBytes: number;
}

export interface PlannedFile {
  /** ชื่อเดิมใน zip (ใช้เปิดอ่านซ้ำตอนอัปโหลด) */
  source: string;
  /** พาธปลายทางสัมพัทธ์กับโฟลเดอร์ release (ผ่านการตัด root และตรวจแล้ว) */
  dest: string;
  size: number;
}

export interface ArchivePlan {
  files: PlannedFile[];
  totalBytes: number;
}

const IGNORED_NAMES = new Set([".ds_store", "thumbs.db"]);
const MAX_PATH_LENGTH = 240;
const MAX_DEPTH = 30;

/**
 * ทำพาธใน archive ให้เป็นรูปมาตรฐาน (ใช้ / เท่านั้น) หรือคืน null ถ้าไม่ปลอดภัย
 * ไม่ปลอดภัย = พาธสัมบูรณ์, มี .., มีอักขระควบคุม/NUL, ชื่อว่าง, ยาวเกิน
 */
export function normalizeArchivePath(name: string): string | null {
  if (name.length === 0 || name.length > MAX_PATH_LENGTH) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(name)) return null;
  const unified = name.replace(/\\/g, "/");
  if (unified.startsWith("/") || /^[A-Za-z]:/.test(unified)) return null;
  const segments = unified.split("/").filter((s) => s.length > 0 && s !== ".");
  if (segments.length === 0 || segments.length > MAX_DEPTH) return null;
  if (segments.some((s) => s === "..")) return null;
  return segments.join("/");
}

/** ไฟล์ที่ไม่ควรขึ้นเซิร์ฟเวอร์เลย (ความลับ/ที่เก็บ git) → ปฏิเสธทั้ง archive */
function isForbiddenSegment(segment: string): boolean {
  const s = segment.toLowerCase();
  return s === ".git" || s === ".env" || s.startsWith(".env.");
}

function isJunk(path: string): boolean {
  const segs = path.split("/");
  if (segs[0] === "__MACOSX") return true;
  return IGNORED_NAMES.has(segs[segs.length - 1]!.toLowerCase());
}

/**
 * ตรวจ archive ทั้งชุดก่อนแตกไฟล์: ขีดจำกัด, พาธ, symlink, โครงสร้างตามชนิดไซต์
 * ถ้า archive ห่อด้วยโฟลเดอร์เดียว (เช่น dist/) จะตัดโฟลเดอร์นั้นออกให้อัตโนมัติ
 */
export function planArchive(entries: ArchiveEntryInfo[], kind: DeployKindName, limits: ArchiveLimits): ArchivePlan {
  const candidates: { source: string; path: string; size: number }[] = [];

  for (const e of entries) {
    if (e.isSymlink) throw new ArchiveError("symlink_not_allowed", `symbolic link is not allowed: ${e.name}`);
    // tar -a / bsdtar ใส่รายการโฟลเดอร์ราก "./" มาด้วย — ไม่มีไฟล์ในนั้น ข้ามได้
    if (e.isDirectory && /^(\.\/+)+$/.test(e.name)) continue;
    const path = normalizeArchivePath(e.name);
    if (path === null) throw new ArchiveError("unsafe_path", `unsafe path in archive: ${e.name.slice(0, 120)}`);
    if (e.isDirectory) continue;
    if (isJunk(path)) continue;
    if (path.split("/").some(isForbiddenSegment)) {
      throw new ArchiveError("forbidden_file", `file not allowed in a deploy: ${path}`);
    }
    candidates.push({ source: e.name, path, size: e.size });
  }

  if (candidates.length === 0) throw new ArchiveError("empty_archive", "archive has no files");
  if (candidates.length > limits.maxFiles) {
    throw new ArchiveError("too_many_files", `archive has more than ${limits.maxFiles} files`);
  }

  const total = candidates.reduce((sum, c) => sum + c.size, 0);
  if (total > limits.maxUnpackedBytes) {
    throw new ArchiveError("too_large_unpacked", "archive is too large once unpacked");
  }

  // ตัด root เดียว: ทุกไฟล์อยู่ใต้โฟลเดอร์ระดับบนชื่อเดียวกัน และไม่มีไฟล์ที่ root
  const tops = new Set(candidates.map((c) => c.path.split("/")[0]!));
  const allNested = candidates.every((c) => c.path.includes("/"));
  const strip = allNested && tops.size === 1 ? `${[...tops][0]}/` : "";

  const files: PlannedFile[] = candidates.map((c) => ({
    source: c.source,
    dest: strip ? c.path.slice(strip.length) : c.path,
    size: c.size,
  }));

  const dests = new Set(files.map((f) => f.dest));
  if (dests.size !== files.length) throw new ArchiveError("duplicate_path", "archive has duplicate file paths");

  const required = kind === "nextjs" ? "server.js" : "index.html";
  if (!dests.has(required)) {
    throw new ArchiveError(
      "missing_entry_file",
      kind === "nextjs"
        ? "Next.js standalone archive must contain server.js at its root"
        : "archive must contain index.html at its root",
    );
  }

  return { files, totalBytes: total };
}
