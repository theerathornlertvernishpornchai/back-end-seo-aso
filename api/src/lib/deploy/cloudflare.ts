import { conflict, HttpError } from "../errors.js";

const API = "https://api.cloudflare.com/client/v4";
const TIMEOUT_MS = 15_000;

export interface CloudflareZone {
  id: string;
  name: string;
  status: string;
}

interface CfResponse<T> {
  success: boolean;
  result: T;
  errors?: { code: number; message: string }[];
  result_info?: { page: number; total_pages: number };
}

async function cf<T>(token: string, path: string, init: RequestInit = {}): Promise<CfResponse<T>> {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      ...init,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers ?? {}) },
    });
  } catch {
    throw new HttpError(502, "cloudflare_unreachable", "cannot reach the Cloudflare API");
  }
  let body: CfResponse<T> | null = null;
  try {
    body = (await res.json()) as CfResponse<T>;
  } catch {
    /* ปล่อยให้ตรวจด้านล่าง */
  }
  if (!res.ok || !body?.success) {
    const msg = body?.errors?.map((e) => e.message).join("; ") || `HTTP ${res.status}`;
    // ไม่ส่งรายละเอียดของ token กลับไป
    throw new HttpError(502, "cloudflare_error", `Cloudflare API error: ${msg}`);
  }
  return body;
}

export async function listZones(token: string): Promise<CloudflareZone[]> {
  const zones: CloudflareZone[] = [];
  for (let page = 1; page <= 20; page++) {
    const body = await cf<CloudflareZone[]>(token, `/zones?per_page=50&page=${page}&status=active`);
    zones.push(...body.result.map((z) => ({ id: z.id, name: z.name, status: z.status })));
    if (!body.result_info || page >= body.result_info.total_pages) break;
  }
  return zones.sort((a, b) => a.name.localeCompare(b.name));
}

export interface DnsRecordInfo {
  id: string;
  type: string;
  content: string;
  proxied: boolean;
}

/** record ทั้งหมดของชื่อนี้ (ใช้ตรวจโดเมนก่อนสร้าง/ก่อนลบ) */
export async function findDnsRecords(token: string, zoneId: string, fqdn: string): Promise<DnsRecordInfo[]> {
  const found = await cf<{ id: string; type: string; content: string; proxied?: boolean }[]>(
    token,
    `/zones/${encodeURIComponent(zoneId)}/dns_records?name=${encodeURIComponent(fqdn)}`,
  );
  return found.result.map((r) => ({ id: r.id, type: r.type, content: r.content, proxied: !!r.proxied }));
}

export type DnsDeleteOutcome = "deleted" | "missing" | "skipped_changed";

/**
 * ลบ record ที่ระบบนี้เคยสร้าง — แต่จะลบก็ต่อเมื่อยังชี้ IP ของเซิร์ฟเวอร์เดิมอยู่
 * ถ้าใครแก้ให้ชี้ที่อื่นแล้ว ถือว่าไม่ใช่ของเราอีกต่อไป จะไม่แตะ
 */
export async function deleteDnsRecordIfOurs(
  token: string,
  zoneId: string,
  fqdn: string,
  recordId: string,
  expectedIp: string | null,
): Promise<DnsDeleteOutcome> {
  const records = await findDnsRecords(token, zoneId, fqdn);
  const rec = records.find((r) => r.id === recordId);
  if (!rec) return "missing";
  if (expectedIp && rec.content !== expectedIp) return "skipped_changed";
  await cf<{ id: string }>(token, `/zones/${encodeURIComponent(zoneId)}/dns_records/${encodeURIComponent(recordId)}`, {
    method: "DELETE",
  });
  return "deleted";
}

export interface DnsEnsureResult {
  recordId: string;
  created: boolean;
}

/**
 * สร้าง A record (proxied) ชี้ไป ip — ถ้ามี record ชื่อเดียวกันอยู่แล้วและชี้ IP เดียวกันจะใช้ต่อ
 * แต่ถ้าชี้ที่อื่นจะไม่เขียนทับ (กันทำเว็บอื่นที่ใช้ชื่อนั้นอยู่พัง)
 */
export async function ensureDnsRecord(token: string, zoneId: string, fqdn: string, ip: string): Promise<DnsEnsureResult> {
  const found = await cf<{ id: string; type: string; content: string }[]>(
    token,
    `/zones/${encodeURIComponent(zoneId)}/dns_records?name=${encodeURIComponent(fqdn)}`,
  );
  if (found.result.length > 0) {
    const same = found.result.find((r) => (r.type === "A" || r.type === "AAAA") && r.content === ip);
    if (same) return { recordId: same.id, created: false };
    throw conflict("dns_record_exists", `a DNS record for ${fqdn} already exists and points elsewhere`, {
      existing: found.result.map((r) => ({ type: r.type, content: r.content })),
    });
  }
  const created = await cf<{ id: string }>(token, `/zones/${encodeURIComponent(zoneId)}/dns_records`, {
    method: "POST",
    body: JSON.stringify({ type: "A", name: fqdn, content: ip, ttl: 1, proxied: true, comment: "created by news-intake deploy" }),
  });
  return { recordId: created.result.id, created: true };
}
