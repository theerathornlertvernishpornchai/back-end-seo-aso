import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";

/**
 * ตรวจว่าโดเมนของไซต์ "ออนไลน์จริงไหม" จากมุมของผู้ใช้ภายนอก (ยิง HTTP(S) จากเซิร์ฟเวอร์ API)
 *
 * ความปลอดภัย: โดเมนมาจากผู้ใช้ จึงกัน SSRF — ตอนเชื่อมต่อจะเลือกเฉพาะ IP สาธารณะ
 * (ตรวจใน lookup ของ socket เอง จึงกัน DNS rebinding ได้ด้วย) ไม่ตาม redirect และไม่อ่าน body
 */

export type HttpState = "online" | "http_error" | "unreachable" | "dns_error" | "blocked";
export type SiteState = HttpState | "no_domain" | "never_deployed";

export interface HttpProbe {
  state: HttpState;
  url: string;
  scheme: "https" | "http" | null;
  status_code: number | null;
  latency_ms: number | null;
  /** รหัสข้อผิดพลาดสั้นๆ (เช่น ECONNREFUSED, ETIMEDOUT, tls_certificate) — ไม่ใช่ข้อความภายใน */
  error: string | null;
  /** https ใช้ไม่ได้แต่ http ใช้ได้ → เก็บสาเหตุไว้เตือน */
  https_error: string | null;
  checked_at: string;
}

// ---------- IP สาธารณะหรือไม่ ----------

function parseIPv4(ip: string): number[] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  return nums.every((n) => n >= 0 && n <= 255) ? nums : null;
}

function parseIPv6(ip: string): number[] | null {
  let text = ip.toLowerCase();
  const zone = text.indexOf("%");
  if (zone >= 0) text = text.slice(0, zone);
  // IPv4 ต่อท้าย (::ffff:1.2.3.4) → แปลงเป็นสอง hextet
  const v4 = /^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text);
  if (v4) {
    const o = parseIPv4(v4[2]!);
    if (!o) return null;
    text = `${v4[1]}${((o[0]! << 8) | o[1]!).toString(16)}:${((o[2]! << 8) | o[3]!).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const toGroups = (s: string) => (s === "" ? [] : s.split(":"));
  const head = toGroups(halves[0]!);
  const tail = halves.length === 2 ? toGroups(halves[1]!) : [];
  if (halves.length === 1 && head.length !== 8) return null;
  if (halves.length === 2 && head.length + tail.length > 7) return null;
  const fill = halves.length === 2 ? new Array<string>(8 - head.length - tail.length).fill("0") : [];
  const groups = [...head, ...fill, ...tail];
  if (groups.length !== 8) return null;
  const nums = groups.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  return nums.every((n) => !Number.isNaN(n)) ? nums : null;
}

function isPublicIPv4(o: number[]): boolean {
  const [a, b, c] = o as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT
  if (a === 169 && b === 254) return false; // link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
  if (a === 192 && b === 168) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 198 && b === 51 && c === 100) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  if (a >= 224) return false; // multicast + reserved + broadcast
  return true;
}

export function isPublicIp(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) {
    const o = parseIPv4(ip);
    return !!o && isPublicIPv4(o);
  }
  if (kind === 6) {
    const g = parseIPv6(ip);
    if (!g) return false;
    const [g0, g1, g2, g3, g4, g5, g6, g7] = g as [number, number, number, number, number, number, number, number];
    if (g.every((x) => x === 0)) return false; // ::
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0 && g7 === 1) return false; // ::1
    // IPv4-mapped (::ffff:a.b.c.d) และ IPv4-compatible → ตัดสินจาก IPv4 ข้างใน
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && (g5 === 0xffff || g5 === 0)) {
      return isPublicIPv4([g6 >> 8, g6 & 255, g7 >> 8, g7 & 255]);
    }
    if (g0 === 0x64 && g1 === 0xff9b) return false; // NAT64
    if ((g0 & 0xfe00) === 0xfc00) return false; // fc00::/7
    if ((g0 & 0xffc0) === 0xfe80) return false; // fe80::/10
    if ((g0 & 0xff00) === 0xff00) return false; // multicast
    if (g0 === 0x2001 && g1 === 0x0db8) return false; // documentation
    if (g0 === 0x2002) return false; // 6to4 (ฝัง IPv4 ใดก็ได้)
    return true;
  }
  return false;
}

// ---------- ยิง HTTP ----------

export interface ProbeOptions {
  timeoutMs?: number;
  httpPort?: number;
  httpsPort?: number;
  /** ใช้ในเทสต์เท่านั้น (ยิงเข้า localhost) — ห้ามเปิดจากค่าที่ผู้ใช้ส่งมา */
  allowPrivate?: boolean;
}

function blockedError(): Error {
  return Object.assign(new Error("address is not public"), { code: "EBLOCKED" });
}

function makeLookup(allowPrivate: boolean) {
  return (
    hostname: string,
    options: dns.LookupOptions,
    callback: (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void,
  ): void => {
    dns.lookup(hostname, { all: true, family: options.family ?? 0 }, (err, addrs) => {
      if (err) return callback(err, "", 0);
      const usable = allowPrivate ? addrs : addrs.filter((a) => isPublicIp(a.address));
      const first = usable[0];
      if (!first) return callback(blockedError(), "", 0);
      if (options.all) return callback(null, usable);
      callback(null, first.address, first.family);
    });
  };
}

function probeOnce(
  scheme: "https" | "http",
  domain: string,
  port: number,
  timeoutMs: number,
  lookup: ReturnType<typeof makeLookup>,
): Promise<{ status: number; latency: number }> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const lib = scheme === "https" ? https : http;
    const req = lib.request(
      {
        host: domain,
        port,
        method: "GET",
        path: "/",
        agent: false,
        lookup: lookup as never,
        headers: { host: domain, "user-agent": "news-intake-deploy-health/1", accept: "*/*", connection: "close" },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        res.destroy();
        req.destroy();
        resolve({ status, latency: Date.now() - started });
      },
    );
    const timer = setTimeout(() => {
      req.destroy(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" }));
    }, timeoutMs);
    req.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    req.on("close", () => clearTimeout(timer));
    req.end();
  });
}

const DNS_CODES = new Set(["ENOTFOUND", "EAI_AGAIN", "ENODATA", "EAI_NODATA", "EAI_NONAME"]);

function errorCode(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code;
  if (typeof code !== "string") return "error";
  if (code.startsWith("CERT_") || code.startsWith("ERR_TLS_CERT") || code === "DEPTH_ZERO_SELF_SIGNED_CERT" || code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE" || code === "SELF_SIGNED_CERT_IN_CHAIN") {
    return "tls_certificate";
  }
  return code.slice(0, 40);
}

export async function probeHttp(domain: string, opts: ProbeOptions = {}): Promise<HttpProbe> {
  const timeoutMs = opts.timeoutMs ?? 8000;
  const lookup = makeLookup(!!opts.allowPrivate);
  const ports = { https: opts.httpsPort ?? 443, http: opts.httpPort ?? 80 };
  const base = { checked_at: new Date().toISOString(), url: `https://${domain}/` };

  let httpsError: string | null = null;
  for (const scheme of ["https", "http"] as const) {
    try {
      const r = await probeOnce(scheme, domain, ports[scheme], timeoutMs, lookup);
      return {
        ...base,
        url: `${scheme}://${domain}/`,
        state: r.status > 0 && r.status < 400 ? "online" : "http_error",
        scheme,
        status_code: r.status,
        latency_ms: r.latency,
        error: null,
        https_error: scheme === "http" ? httpsError : null,
      };
    } catch (err) {
      const code = errorCode(err);
      if (scheme === "https") httpsError = code;
      // DNS ไม่พบ / ถูกบล็อก: ลอง http ก็ได้ผลเหมือนกัน จึงหยุดเลย
      if (DNS_CODES.has(code) || code === "EBLOCKED" || scheme === "http") {
        const state: HttpState = DNS_CODES.has(code) ? "dns_error" : code === "EBLOCKED" ? "blocked" : "unreachable";
        return {
          ...base,
          state,
          scheme: null,
          status_code: null,
          latency_ms: null,
          error: scheme === "http" && httpsError ? httpsError : code,
          https_error: httpsError,
        };
      }
    }
  }
  // ไม่ควรมาถึง (วนครบสองรอบแล้วต้อง return ในลูป)
  return { ...base, state: "unreachable", scheme: null, status_code: null, latency_ms: null, error: "error", https_error: httpsError };
}

/** สถานะรวมของไซต์ ใช้แสดงเป็นป้ายเดียว */
export function siteState(site: { domain: string | null; currentRelease: string | null }, probe: HttpProbe | null): SiteState {
  if (!site.domain) return "no_domain";
  if (!site.currentRelease) return "never_deployed";
  return probe?.state ?? "unreachable";
}

// ---------- ผลจาก `site-deploy status` ----------

export interface HelperStatus {
  deployed: boolean;
  release: string | null;
  vhost: boolean;
  /** active | inactive | failed | activating | unknown | n/a */
  service: string;
}

/** แยกผลแบบ key=value อย่างเข้มงวด — ค่าที่ไม่รู้จักถือว่าอ่านไม่ได้ (คืน null) */
export function parseHelperStatus(stdout: string): HelperStatus | null {
  const map = new Map<string, string>();
  for (const line of stdout.split("\n")) {
    const m = /^([a-z]+)=(.{0,64})$/.exec(line.trim());
    if (m) map.set(m[1]!, m[2]!);
  }
  const deployed = map.get("deployed");
  const release = map.get("release");
  const vhost = map.get("vhost");
  const service = map.get("service");
  if (!deployed || !release || !vhost || !service) return null;
  if (deployed !== "yes" && deployed !== "no") return null;
  if (vhost !== "yes" && vhost !== "no") return null;
  if (release !== "none" && !/^\d{14}$/.test(release)) return null;
  if (!/^[a-z/-]{1,16}$/.test(service)) return null;
  return { deployed: deployed === "yes", release: release === "none" ? null : release, vhost: vhost === "yes", service };
}
