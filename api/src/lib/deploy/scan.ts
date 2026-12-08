/**
 * สแกนโดเมนที่ nginx บนเซิร์ฟเวอร์ปลายทางใช้อยู่ — ฟังก์ชันล้วน ไม่แตะเครือข่าย
 * ผลลัพธ์จาก `grep -RHoE 'server_name[^;]*;' /etc/nginx` ถูกแปลงเป็นรายการ (โดเมน + ไฟล์) เพื่อเทียบกับโดเมนที่จะสร้าง
 */

import { toAsciiHost } from "./validate.js";

export interface ServerDomainEntry {
  /** ชื่อใน server_name (ตัวพิมพ์เล็ก) เช่น example.com หรือ *.example.com */
  pattern: string;
  /** ไฟล์ nginx ที่ประกาศชื่อนี้ */
  file: string;
}

// บรรทัดรูปแบบ: /etc/nginx/sites-enabled/x:server_name a.com www.a.com;
const LINE_RE = /^(\/[^:\s]+):\s*server_name\s+(.+?);?\s*$/;

export function parseNginxServerNames(output: string): ServerDomainEntry[] {
  const entries: ServerDomainEntry[] = [];
  for (const raw of output.split("\n")) {
    const m = LINE_RE.exec(raw.trim());
    if (!m) continue;
    for (const token of m[2]!.split(/\s+/)) {
      const name = token.toLowerCase();
      // _ = catch-all, ~regex และ $variable ไม่ใช่โดเมนจริงจึงข้าม
      if (name === "" || name === "_" || name.startsWith("~") || name.startsWith("$")) continue;
      entries.push({ pattern: name, file: m[1]! });
    }
  }
  return entries;
}

/** pattern ตรงกับโดเมนหรือไม่ — *.example.com ครอบคลุมซับโดเมนหนึ่งระดับขึ้นไป แต่ไม่รวม example.com เอง */
export function patternMatches(pattern: string, domain: string): boolean {
  // เทียบเป็น ASCII (Punycode) เพื่อให้โดเมนไทยใน nginx กับที่ผู้ใช้กรอกตรงกัน
  const d = toAsciiHost(domain) || domain.toLowerCase();
  if (pattern.startsWith("*.")) {
    const base = toAsciiHost(pattern.slice(2)) || pattern.slice(2).toLowerCase();
    const suffix = `.${base}`;
    return d.endsWith(suffix) && d.length > suffix.length;
  }
  const p = toAsciiHost(pattern) || pattern.toLowerCase();
  return p === d;
}

/** ไฟล์ที่ระบบนี้สร้างให้ไซต์ชื่อนี้ (conf ของ site-deploy) */
export function isSiteFile(file: string, siteName: string): boolean {
  return file.endsWith(`/site-${siteName}.conf`);
}

/** รายการที่ชน: pattern ของ nginx ตรงกับโดเมนที่จะสร้าง และไม่ใช่ไฟล์ของไซต์ที่กำลังจะถูกแทนที่ */
export function findDomainConflicts(
  entries: ServerDomainEntry[],
  domain: string,
  replacing: { name: string } | null,
): ServerDomainEntry[] {
  return entries.filter(
    (e) => patternMatches(e.pattern, domain) && !(replacing && isSiteFile(e.file, replacing.name)),
  );
}