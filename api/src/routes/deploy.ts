import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { FastifyInstance } from "fastify";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import type { Env } from "../config.js";
import { actorOf, requireAdmin } from "../auth.js";
import { prisma, writeAudit } from "../db.js";
import { conflict, HttpError, notFound, unprocessable } from "../lib/errors.js";
import { encryptSecret, parseSecretKey } from "../lib/secretbox.js";
import { listZip } from "../lib/deploy/archive.js";
import { ensureDnsRecord, findDnsRecords, listZones, type CloudflareZone } from "../lib/deploy/cloudflare.js";
import { probeHttp, siteState, type HttpProbe } from "../lib/deploy/health.js";
import { findDomainConflicts, type ServerDomainEntry } from "../lib/deploy/scan.js";
import {
  fetchServerStatus,
  scanServerDomains,
  probeTarget,
  removeSite,
  rollbackSite,
  runDeployment,
  tryLockSite,
  unlockSite,
} from "../lib/deploy/service.js";
import {
  allocatePort,
  ArchiveError,
  domainInZone,
  isValidHost,
  newReleaseId,
  normalizeDomain,
  planArchive,
  RELEASE_RE,
  SLUG_RE,
} from "../lib/deploy/validate.js";

const idParam = z.object({ id: z.coerce.number().int().positive() });

function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw unprocessable(
      "validation failed",
      r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  }
  return r.data;
}

const targetBody = z
  .object({
    name: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,62}$/, "use lowercase letters, digits or -"),
    host: z.string().trim().min(1).max(255).refine(isValidHost, "invalid host"),
    ssh_port: z.number().int().min(1).max(65535).default(22),
    ssh_user: z.string().trim().regex(/^[a-z_][a-z0-9_-]{0,31}$/, "invalid user").default("deploy"),
    public_ip: z.union([z.ipv4(), z.ipv6()]).optional(),
    /** รหัสผ่านของ user deploy บนเซิร์ฟเวอร์ปลายทาง (เก็บเข้ารหัส ไม่แสดงกลับ) */
    ssh_password: z.string().min(12).max(256),
    port_range_start: z.number().int().min(1024).max(65535).default(4000),
    port_range_end: z.number().int().min(1024).max(65535).default(4999),
  })
  .refine((v) => v.port_range_start <= v.port_range_end, { message: "port range is reversed", path: ["port_range_end"] });

const targetPatchBody = z
  .object({ disabled: z.boolean().optional(), reset_fingerprint: z.literal(true).optional() })
  .refine((v) => Object.keys(v).length > 0, { message: "nothing to update" });

const targetTestBody = z.object({ confirm_fingerprint: z.string().trim().max(128).optional() }).default({});

const siteBody = z.object({
  target_id: z.number().int().positive(),
  name: z.string().trim().regex(SLUG_RE, "use lowercase letters, digits or - (max 40)"),
  kind: z.enum(["static", "spa", "nextjs"]),
  domain: z.string().trim().max(253).optional(),
  zone_id: z.string().trim().min(1).max(64).optional(),
  /** โดเมนนี้ถูกไซต์อื่นใช้อยู่ → ลบไซต์เดิมทิ้งทั้งหมดแล้วสร้างไซต์ใหม่แทน (ต้องส่ง true ชัดเจน) */
  replace_existing: z.boolean().optional(),
});

const statusQuery = z.object({ deep: z.enum(["0", "1"]).default("0") });

const domainCheckQuery = z.object({
  domain: z.string().trim().min(1).max(253),
  zone_id: z.string().trim().min(1).max(64).optional(),
  target_id: z.coerce.number().int().positive().optional(),
});

const deleteSiteQuery = z.object({
  /** ต้องพิมพ์ชื่อไซต์ให้ตรง กันกดลบพลาด */
  confirm: z.string().trim().min(1).max(64),
  delete_dns: z.enum(["true", "false"]).default("true"),
  /** ลบจากระบบนี้แม้ลบบนเซิร์ฟเวอร์ไม่สำเร็จ (ไฟล์อาจค้างบนเซิร์ฟเวอร์) */
  force: z.enum(["true", "false"]).default("false"),
});

const rollbackBody = z.object({ release: z.string().regex(RELEASE_RE) });

const siteListQuery = z.object({ target_id: z.coerce.number().int().positive().optional() });

type TargetRow = Prisma.DeployTargetGetPayload<Record<string, never>>;

function targetDto(t: TargetRow, sitesCount: number) {
  return {
    id: t.id,
    name: t.name,
    host: t.host,
    ssh_port: t.sshPort,
    ssh_user: t.sshUser,
    auth_method: t.authMethod,
    public_ip: t.publicIp,
    host_fingerprint: t.hostFingerprint,
    verified: !!t.hostFingerprint,
    port_range: { start: t.portRangeStart, end: t.portRangeEnd },
    disabled: !!t.disabledAt,
    sites_count: sitesCount,
    created_at: t.createdAt.toISOString(),
  };
}

type SiteWithRefs = Prisma.DeploySiteGetPayload<{
  include: { target: { select: { name: true } }; deployments: true };
}>;

function deploymentDto(d: SiteWithRefs["deployments"][number], withLog: boolean) {
  return {
    id: d.id,
    site_id: d.siteId,
    release: d.release,
    status: d.status,
    kind: d.kind,
    size_bytes: d.sizeBytes,
    file_count: d.fileCount,
    created_at: d.createdAt.toISOString(),
    finished_at: d.finishedAt?.toISOString() ?? null,
    actor_admin_id: d.actorAdminId,
    ...(withLog ? { log: d.log } : {}),
  };
}

function siteDto(s: SiteWithRefs) {
  const last = s.deployments[0];
  return {
    id: s.id,
    target_id: s.targetId,
    target_name: s.target.name,
    name: s.name,
    kind: s.kind,
    domain: s.domain,
    url: s.domain ? `https://${s.domain}` : null,
    port: s.port,
    zone_id: s.zoneId,
    /** ระบบนี้สร้าง DNS record ให้ไซต์นี้ไว้ (ลบไซต์แล้วลบ record ตามได้) */
    dns_managed: !!s.dnsRecordId,
    current_release: s.currentRelease,
    last_deployment: last ? deploymentDto(last, false) : null,
    created_at: s.createdAt.toISOString(),
  };
}

function requireSecretKey(env: Env): void {
  try {
    parseSecretKey(env.DEPLOY_SECRET_KEY);
  } catch {
    throw new HttpError(503, "deploy_not_configured", "DEPLOY_SECRET_KEY is not set (or invalid) on the API server");
  }
}

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

/** รับ body เป็น stream ลงไฟล์ชั่วคราว พร้อมนับไบต์จริง (ไม่เชื่อ content-length) */
async function receiveToFile(source: Readable, dest: string, maxBytes: number): Promise<number> {
  let total = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      total += chunk.length;
      if (total > maxBytes) cb(new HttpError(413, "payload_too_large", `upload is larger than ${maxBytes} bytes`));
      else cb(null, chunk);
    },
  });
  await pipeline(source, counter, createWriteStream(dest, { mode: 0o600 }));
  if (total === 0) throw unprocessable("empty upload");
  return total;
}

const ZONE_CACHE_MS = 60_000;

export function registerDeployRoutes(app: FastifyInstance, deps: { env: Env }) {
  const { env } = deps;
  const adminOnly = { preHandler: requireAdmin("admin") };
  const owner = { preHandler: requireAdmin("owner") };

  let zoneCache: { at: number; zones: CloudflareZone[] } | null = null;
  async function zones(): Promise<CloudflareZone[]> {
    if (!env.CLOUDFLARE_API_TOKEN) return [];
    if (zoneCache && Date.now() - zoneCache.at < ZONE_CACHE_MS) return zoneCache.zones;
    const z = await listZones(env.CLOUDFLARE_API_TOKEN);
    zoneCache = { at: Date.now(), zones: z };
    return z;
  }

  // ผลตรวจ HTTP จำไว้ช่วงสั้นๆ กันหน้าเว็บหลายแท็บ/หลายแถวยิงซ้ำถี่
  const probeCache = new Map<number, { at: number; probe: HttpProbe }>();
  const PROBE_CACHE_MS = 10_000;

  // ผลสแกน nginx ของเซิร์ฟเวอร์ (แคช 30 วินาทีสำหรับการพิมพ์โดเมน; การสร้างไซต์และปุ่มสแกนขอข้อมูลสดเสมอ)
  const SCAN_TTL_MS = 30_000;
  const scanCache = new Map<number, { at: number; entries: ServerDomainEntry[] }>();
  async function scanTarget(target: TargetRow, fresh: boolean): Promise<ServerDomainEntry[]> {
    requireSecretKey(env);
    const hit = scanCache.get(target.id);
    if (!fresh && hit && Date.now() - hit.at < SCAN_TTL_MS) return hit.entries;
    const entries = await scanServerDomains(target, env);
    scanCache.set(target.id, { at: Date.now(), entries });
    return entries;
  }

  // ---------- สถานะการตั้งค่า / Cloudflare ----------

  app.get("/v1/admin/deploy/config", adminOnly, async () => {
    let secretKey = true;
    try {
      parseSecretKey(env.DEPLOY_SECRET_KEY);
    } catch {
      secretKey = false;
    }
    return {
      secret_key_configured: secretKey,
      cloudflare_configured: !!env.CLOUDFLARE_API_TOKEN,
      max_upload_bytes: env.DEPLOY_MAX_BYTES,
      max_unpacked_bytes: env.DEPLOY_MAX_UNPACKED_BYTES,
    };
  });

  app.get("/v1/admin/deploy/cloudflare/zones", adminOnly, async () => {
    if (!env.CLOUDFLARE_API_TOKEN) return { configured: false, zones: [] };
    return { configured: true, zones: await zones() };
  });

  // ---------- เซิร์ฟเวอร์ปลายทาง (owner เท่านั้น เพราะเก็บ SSH key) ----------

  app.get("/v1/admin/deploy/targets", adminOnly, async () => {
    const rows = await prisma.deployTarget.findMany({ orderBy: { id: "asc" }, include: { _count: { select: { sites: true } } } });
    return rows.map((r) => targetDto(r, r._count.sites));
  });

  app.post("/v1/admin/deploy/targets", owner, async (request, reply) => {
    requireSecretKey(env);
    const body = parse(targetBody, request.body);

    const publicIp = body.public_ip ?? (/^\d{1,3}(\.\d{1,3}){3}$/.test(body.host) ? body.host : null);
    try {
      const created = await prisma.deployTarget.create({
        data: {
          name: body.name,
          host: body.host,
          sshPort: body.ssh_port,
          sshUser: body.ssh_user,
          publicIp,
          sshKeyEnc: encryptSecret(body.ssh_password, parseSecretKey(env.DEPLOY_SECRET_KEY)),
          authMethod: "password",
          portRangeStart: body.port_range_start,
          portRangeEnd: body.port_range_end,
        },
      });
      await writeAudit(prisma, { ...actorOf(request), action: "deploy.target_create", entityType: "deploy_target", entityId: created.id, detail: { name: created.name, host: created.host } });
      return reply.code(201).send(targetDto(created, 0));
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict("duplicate_name", "a server with this name already exists");
      throw err;
    }
  });

  app.patch<{ Params: { id: string } }>("/v1/admin/deploy/targets/:id", owner, async (request) => {
    const id = parse(idParam, request.params).id;
    const patch = parse(targetPatchBody, request.body);
    const current = await prisma.deployTarget.findUnique({ where: { id } });
    if (!current) throw notFound("server");
    const data: Prisma.DeployTargetUpdateInput = {};
    if (patch.disabled !== undefined) data.disabledAt = patch.disabled ? new Date() : null;
    if (patch.reset_fingerprint) data.hostFingerprint = null;
    const updated = await prisma.deployTarget.update({ where: { id }, data, include: { _count: { select: { sites: true } } } });
    await writeAudit(prisma, { ...actorOf(request), action: "deploy.target_update", entityType: "deploy_target", entityId: id, detail: { fields: Object.keys(patch) } });
    return targetDto(updated, updated._count.sites);
  });

  // สแกนโดเมนบน nginx ของเซิร์ฟเวอร์ แล้วบอกว่ารายการไหนจัดการโดยระบบนี้ และรายการไหนเป็นของเดิมที่อยู่บนเครื่อง
  app.get<{ Params: { id: string } }>("/v1/admin/deploy/targets/:id/scan", adminOnly, async (request) => {
    const id = parse(idParam, request.params).id;
    const target = await prisma.deployTarget.findUnique({ where: { id } });
    if (!target) throw notFound("server");
    if (!target.hostFingerprint) throw conflict("host_not_verified", "confirm the server host key fingerprint before scanning");

    const entries = await scanTarget(target, true);
    const managed = await prisma.deploySite.findMany({
      where: { targetId: id, domain: { not: null } },
      select: { id: true, name: true, domain: true },
    });
    const byDomain = new Map(managed.map((m) => [m.domain!, m]));
    const seen = new Set<string>();
    const rows: { domain: string; file: string; kind: "managed" | "external"; site: { id: number; name: string } | null }[] = [];
    for (const e of entries) {
      const key = `${e.pattern}\u0000${e.file}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const site = byDomain.get(e.pattern) ?? null;
      rows.push({
        domain: e.pattern,
        file: e.file,
        kind: site ? "managed" : "external",
        site: site ? { id: site.id, name: site.name } : null,
      });
    }
    rows.sort((a, b) => a.domain.localeCompare(b.domain) || a.file.localeCompare(b.file));
    return { scanned_at: new Date().toISOString(), count: rows.length, entries: rows };
  });

  // ทดสอบเชื่อมต่อ: ยังไม่ยืนยัน → คืน fingerprint ให้ owner เทียบ แล้วเรียกซ้ำพร้อม confirm_fingerprint เพื่อบันทึก
  app.post<{ Params: { id: string } }>("/v1/admin/deploy/targets/:id/test", owner, async (request) => {
    requireSecretKey(env);
    const id = parse(idParam, request.params).id;
    const body = parse(targetTestBody, request.body);
    const target = await prisma.deployTarget.findUnique({ where: { id } });
    if (!target) throw notFound("server");

    const result = await probeTarget(target, env);
    let pinned = result.pinned;
    if (!target.hostFingerprint && body.confirm_fingerprint) {
      if (body.confirm_fingerprint !== result.fingerprint) {
        throw conflict("fingerprint_mismatch", "the confirmed fingerprint does not match what the server presented", {
          presented: result.fingerprint,
        });
      }
      await prisma.deployTarget.update({ where: { id }, data: { hostFingerprint: result.fingerprint } });
      await writeAudit(prisma, { ...actorOf(request), action: "deploy.target_pin", entityType: "deploy_target", entityId: id, detail: { fingerprint: result.fingerprint } });
      pinned = true;
    }
    return { fingerprint: result.fingerprint, helper_ok: result.helper_ok, helper_output: result.helper_output, pinned };
  });

  // ---------- ไซต์ ----------

  const siteInclude = {
    target: { select: { name: true } },
    deployments: { orderBy: { id: "desc" }, take: 1 },
  } satisfies Prisma.DeploySiteInclude;

  app.get("/v1/admin/deploy/sites", adminOnly, async (request) => {
    const q = parse(siteListQuery, request.query);
    const rows = await prisma.deploySite.findMany({
      where: q.target_id ? { targetId: q.target_id } : {},
      include: siteInclude,
      orderBy: { id: "desc" },
    });
    return rows.map(siteDto);
  });

  // สถานะออนไลน์ของไซต์: ยิง HTTP(S) ไปที่โดเมนจริง; deep=1 เพิ่มการถามเซิร์ฟเวอร์ปลายทางผ่าน SSH (vhost/service/release)
  app.get<{ Params: { id: string } }>("/v1/admin/deploy/sites/:id/status", adminOnly, async (request) => {
    const id = parse(idParam, request.params).id;
    const q = parse(statusQuery, request.query);
    const site = await prisma.deploySite.findUnique({ where: { id }, include: { target: true } });
    if (!site) throw notFound("site");

    let http: HttpProbe | null = null;
    if (site.domain && site.currentRelease) {
      const cached = probeCache.get(id);
      if (cached && Date.now() - cached.at < PROBE_CACHE_MS) {
        http = cached.probe;
      } else {
        http = await probeHttp(site.domain);
        probeCache.set(id, { at: Date.now(), probe: http });
      }
    }
    const server = q.deep === "1" ? await fetchServerStatus(site, env) : null;
    return { site_id: id, state: siteState(site, http), http, server, checked_at: new Date().toISOString() };
  });

  // ตรวจโดเมนก่อนสร้างไซต์: ใครใช้อยู่ และ DNS ใน Cloudflare เป็นอย่างไร
  app.get("/v1/admin/deploy/domains/check", adminOnly, async (request) => {
    const q = parse(domainCheckQuery, request.query);
    const domain = normalizeDomain(q.domain);
    if (!domain) return { domain: q.domain, valid: false, used_by: null, dns: null, on_server: null };

    const used = await prisma.deploySite.findUnique({ where: { domain }, include: { target: { select: { name: true } } } });
    const usedBy = used
      ? {
          id: used.id,
          name: used.name,
          kind: used.kind,
          target_id: used.targetId,
          target_name: used.target.name,
          current_release: used.currentRelease,
          dns_managed: !!used.dnsRecordId,
        }
      : null;

    // nginx บนเซิร์ฟเวอร์เป้าหมายประกาศโดเมนนี้อยู่แล้วหรือไม่ (ไม่นับไฟล์ของไซต์ที่กำลังถูกใช้โดเมนนี้บนเซิร์ฟเวอร์เดียวกัน)
    let onServer: { checked: true; conflicts: { domain: string; file: string }[] } | { checked: false; error: string } | null = null;
    if (q.target_id) {
      const target = await prisma.deployTarget.findUnique({ where: { id: q.target_id } });
      if (target) {
        try {
          const entries = await scanTarget(target, false);
          const replacing = used && used.targetId === target.id ? { name: used.name } : null;
          onServer = {
            checked: true,
            conflicts: findDomainConflicts(entries, domain, replacing).map((c) => ({ domain: c.pattern, file: c.file })),
          };
        } catch (err) {
          onServer = { checked: false, error: err instanceof Error ? err.message : "scan failed" };
        }
      }
    }

    let dns: {
      checked: true;
      records: { type: string; content: string; proxied: boolean }[];
      points_to_target: boolean | null;
      owned_by_used_site: boolean;
      conflict: boolean;
    } | null = null;
    if (q.zone_id && env.CLOUDFLARE_API_TOKEN) {
      const zone = (await zones()).find((z) => z.id === q.zone_id);
      if (!zone) throw unprocessable("unknown Cloudflare zone");
      if (!domainInZone(domain, zone.name)) return { domain, valid: false, used_by: usedBy, dns: null, on_server: onServer };
      const target = q.target_id ? await prisma.deployTarget.findUnique({ where: { id: q.target_id }, select: { publicIp: true } }) : null;
      const records = await findDnsRecords(env.CLOUDFLARE_API_TOKEN, zone.id, domain);
      const address = records.filter((r) => r.type === "A" || r.type === "AAAA");
      const pointsToTarget = target?.publicIp ? address.some((r) => r.content === target.publicIp) : null;
      const owned = !!used?.dnsRecordId && records.some((r) => r.id === used.dnsRecordId);
      dns = {
        checked: true,
        records: records.map((r) => ({ type: r.type, content: r.content, proxied: r.proxied })),
        points_to_target: pointsToTarget,
        owned_by_used_site: owned,
        conflict: records.length > 0 && !pointsToTarget && !owned,
      };
    }
    return { domain, valid: true, used_by: usedBy, dns, on_server: onServer };
  });

  // ลบไซต์ทั้งหมด (เซิร์ฟเวอร์ + DNS ที่เราสร้าง + ประวัติ) — ย้อนกลับไม่ได้
  app.delete<{ Params: { id: string } }>("/v1/admin/deploy/sites/:id", adminOnly, async (request) => {
    const id = parse(idParam, request.params).id;
    const q = parse(deleteSiteQuery, request.query);
    const force = q.force === "true";
    const site = await prisma.deploySite.findUnique({ where: { id }, include: { target: true } });
    if (!site) throw notFound("site");
    if (q.confirm !== site.name) throw unprocessable("confirmation does not match the site name");
    if (!force) requireSecretKey(env);

    if (!tryLockSite(id)) throw conflict("deploy_in_progress", "a deploy or rollback is running for this site");
    try {
      const result = await removeSite({ env, site, deleteDns: q.delete_dns === "true", force, actor: actorOf(request) });
      probeCache.delete(id);
      return { deleted: true, ...result };
    } finally {
      unlockSite(id);
    }
  });

  app.post("/v1/admin/deploy/sites", adminOnly, async (request, reply) => {
    const body = parse(siteBody, request.body);
    const target = await prisma.deployTarget.findUnique({ where: { id: body.target_id } });
    if (!target) throw notFound("server");
    if (target.disabledAt) throw conflict("target_disabled", "this server is disabled");

    let domain: string | null = null;
    if (body.domain) {
      domain = normalizeDomain(body.domain);
      if (!domain) throw unprocessable("invalid domain");
    }
    if (body.zone_id && !domain) throw unprocessable("zone_id requires a domain");

    // โดเมนนี้มีไซต์อื่นใช้อยู่ไหม — ถ้ามี ต้องให้ผู้ใช้ยืนยัน "แทนที่" ชัดเจนเท่านั้น
    let replacing: Prisma.DeploySiteGetPayload<{ include: { target: true } }> | null = null;
    if (domain) {
      const existing = await prisma.deploySite.findUnique({ where: { domain }, include: { target: true } });
      if (existing) {
        if (!body.replace_existing) {
          throw conflict("duplicate_domain", "this domain is already used by another site", {
            site: {
              id: existing.id,
              name: existing.name,
              kind: existing.kind,
              target_name: existing.target.name,
              current_release: existing.currentRelease,
            },
          });
        }
        replacing = existing;
      }
    }

    // nginx บนเซิร์ฟเวอร์นี้ประกาศโดเมนนี้อยู่แล้ว (เว็บเดิมที่ระบบนี้ไม่ได้จัดการ) → ไม่สร้างทับ
    // ตรวจไม่ได้ให้หยุดไว้ก่อน (fail closed) ไม่ปล่อยให้ผ่าน
    if (domain) {
      let entries: ServerDomainEntry[];
      try {
        entries = await scanTarget(target, true);
      } catch (err) {
        throw new HttpError(502, "server_scan_failed", `cannot read nginx on this server to check the domain: ${err instanceof Error ? err.message : "unknown error"}`);
      }
      const clashes = findDomainConflicts(entries, domain, replacing);
      if (clashes.length > 0) {
        throw conflict("domain_in_use_on_server", `${domain} is already served by nginx on this server`, {
          files: [...new Set(clashes.map((c) => c.file))],
        });
      }
    }

    const sameName = await prisma.deploySite.findUnique({ where: { targetId_name: { targetId: target.id, name: body.name } } });
    if (sameName && sameName.id !== replacing?.id) {
      throw conflict("duplicate_name", "a site with this name already exists on this server");
    }

    let port: number | null = null;
    if (body.kind === "nextjs") {
      // port ของไซต์ที่กำลังจะถูกแทนที่จะว่างหลังลบ จึงไม่นับ
      const used = await prisma.deploySite.findMany({
        where: { targetId: target.id, port: { not: null }, ...(replacing ? { id: { not: replacing.id } } : {}) },
        select: { port: true },
      });
      port = allocatePort(
        used.map((u) => u.port as number),
        target.portRangeStart,
        target.portRangeEnd,
      );
      if (port === null) throw conflict("no_free_port", "no free port left in this server's port range");
    }

    // ตรวจเงื่อนไข DNS ให้ครบ "ก่อน" ลบของเดิม เพื่อไม่ให้ลบไปแล้วสร้างใหม่ไม่ได้
    let zone: CloudflareZone | undefined;
    let keepDns = false;
    if (domain && body.zone_id) {
      if (!env.CLOUDFLARE_API_TOKEN) throw new HttpError(503, "cloudflare_not_configured", "CLOUDFLARE_API_TOKEN is not set on the API server");
      if (!target.publicIp) throw unprocessable("this server has no public IP; set one to create DNS records");
      zone = (await zones()).find((z) => z.id === body.zone_id);
      if (!zone) throw unprocessable("unknown Cloudflare zone");
      if (!domainInZone(domain, zone.name)) throw unprocessable(`domain must be ${zone.name} or a subdomain of it`);

      const records = await findDnsRecords(env.CLOUDFLARE_API_TOKEN, zone.id, domain);
      const usable = records.some((r) => {
        if (r.type !== "A" && r.type !== "AAAA") return false;
        if (r.content === target.publicIp) return true;
        // record ที่ระบบนี้สร้างให้ไซต์เดิม และยังไม่มีใครแก้ → ลบแล้วสร้างใหม่ได้
        return !!replacing && r.id === replacing.dnsRecordId && r.content === replacing.target.publicIp;
      });
      if (records.length > 0 && !usable) {
        throw conflict("dns_record_exists", `a DNS record for ${domain} already exists and points elsewhere`, {
          existing: records.map((r) => ({ type: r.type, content: r.content })),
        });
      }
      // ไซต์เดิมกับใหม่ชี้ IP เดียวกันใน zone เดียวกัน → ใช้ record เดิมต่อ ไม่ต้องลบแล้วสร้าง (ไม่มีช่วง DNS หาย)
      keepDns = !!replacing && replacing.zoneId === zone.id && replacing.target.publicIp === target.publicIp;
    }

    if (replacing) {
      if (!tryLockSite(replacing.id)) throw conflict("deploy_in_progress", "the existing site is being deployed right now; try again later");
      try {
        await removeSite({ env, site: replacing, deleteDns: !keepDns, force: false, actor: actorOf(request) });
        probeCache.delete(replacing.id);
      } finally {
        unlockSite(replacing.id);
      }
    }

    let dnsRecordId: string | null = null;
    if (domain && zone && env.CLOUDFLARE_API_TOKEN && target.publicIp) {
      const dns = await ensureDnsRecord(env.CLOUDFLARE_API_TOKEN, zone.id, domain, target.publicIp);
      dnsRecordId = dns.recordId;
    }

    try {
      const created = await prisma.deploySite.create({
        data: {
          targetId: target.id,
          name: body.name,
          kind: body.kind,
          domain,
          port,
          zoneId: body.zone_id ?? null,
          dnsRecordId,
          createdByAdminId: request.auth!.adminId,
          createdByKeyId: request.auth!.keyId,
        },
        include: siteInclude,
      });
      await writeAudit(prisma, {
        ...actorOf(request),
        action: "deploy.site_create",
        entityType: "deploy_site",
        entityId: created.id,
        detail: { name: created.name, kind: created.kind, domain, port, dns_created: !!dnsRecordId, replaced_site: replacing?.name ?? null },
      });
      return reply.code(201).send(siteDto(created));
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict("duplicate", "name, domain or port is already in use; try again");
      throw err;
    }
  });

  app.get<{ Params: { id: string } }>("/v1/admin/deploy/sites/:id/deployments", adminOnly, async (request) => {
    const id = parse(idParam, request.params).id;
    const site = await prisma.deploySite.findUnique({ where: { id }, select: { id: true } });
    if (!site) throw notFound("site");
    const rows = await prisma.deployment.findMany({ where: { siteId: id }, orderBy: { id: "desc" }, take: 50 });
    return rows.map((d) => deploymentDto(d, false));
  });

  app.get<{ Params: { id: string } }>("/v1/admin/deploy/deployments/:id", adminOnly, async (request) => {
    const id = parse(idParam, request.params).id;
    const row = await prisma.deployment.findUnique({ where: { id } });
    if (!row) throw notFound("deployment");
    return deploymentDto(row, true);
  });

  app.post<{ Params: { id: string } }>("/v1/admin/deploy/sites/:id/rollback", adminOnly, async (request) => {
    requireSecretKey(env);
    const id = parse(idParam, request.params).id;
    const body = parse(rollbackBody, request.body);
    const site = await prisma.deploySite.findUnique({ where: { id }, include: { target: true } });
    if (!site) throw notFound("site");
    if (site.target.disabledAt) throw conflict("target_disabled", "this server is disabled");
    if (site.currentRelease === body.release) throw conflict("already_current", "this release is already active");
    const known = await prisma.deployment.findFirst({ where: { siteId: id, release: body.release, status: "succeeded" } });
    if (!known) throw notFound("release");

    if (!tryLockSite(id)) throw conflict("deploy_in_progress", "another deploy or rollback is running for this site");
    try {
      const result = await rollbackSite({ env, site, release: body.release, actor: actorOf(request) });
      return { deployment_id: result.deploymentId, release: body.release, status: "succeeded" };
    } finally {
      unlockSite(id);
    }
  });

  // ---------- อัปโหลดแล้ว deploy (ส่ง zip เป็น body ตรงๆ) ----------
  // แยก scope เพื่อให้ content-type parser แบบ stream ใช้เฉพาะ route นี้
  void app.register(async (scope) => {
    scope.addContentTypeParser(
      ["application/zip", "application/x-zip-compressed", "application/octet-stream"],
      (_req, payload, done) => done(null, payload),
    );

    scope.post<{ Params: { id: string } }>(
      "/v1/admin/deploy/sites/:id/deployments",
      { ...adminOnly, bodyLimit: env.DEPLOY_MAX_BYTES + 1024 * 1024 },
      async (request, reply) => {
        requireSecretKey(env);
        const id = parse(idParam, request.params).id;
        const site = await prisma.deploySite.findUnique({ where: { id }, include: { target: true } });
        if (!site) throw notFound("site");
        if (site.target.disabledAt) throw conflict("target_disabled", "this server is disabled");
        if (!site.target.hostFingerprint) {
          throw conflict("host_not_verified", "confirm the server host key fingerprint before deploying");
        }

        const declared = Number(request.headers["content-length"] ?? 0);
        if (declared > env.DEPLOY_MAX_BYTES) {
          throw new HttpError(413, "payload_too_large", `upload is larger than ${env.DEPLOY_MAX_BYTES} bytes`);
        }
        if (!tryLockSite(id)) throw conflict("deploy_in_progress", "another deploy is running for this site");

        let handedOff = false;
        let zipPath: string | null = null;
        try {
          const dir = await mkdtemp(join(env.DEPLOY_TMP_DIR ?? tmpdir(), "deploy-"));
          zipPath = join(dir, "upload.zip");
          const bytes = await receiveToFile(request.body as Readable, zipPath, env.DEPLOY_MAX_BYTES);

          // ตรวจให้จบก่อนตอบ เพื่อให้ข้อผิดพลาดของไฟล์ (เช่นไม่มี index.html) ขึ้นทันที
          try {
            const entries = await listZip(zipPath, env.DEPLOY_MAX_FILES);
            planArchive(entries, site.kind, { maxFiles: env.DEPLOY_MAX_FILES, maxUnpackedBytes: env.DEPLOY_MAX_UNPACKED_BYTES });
          } catch (err) {
            if (err instanceof ArchiveError) throw unprocessable(err.message, { code: err.code });
            throw err;
          }

          const release = newReleaseId();
          const actor = actorOf(request);
          const deployment = await prisma.deployment.create({
            data: { siteId: id, release, status: "running", log: "", actorKeyId: actor.actorKeyId, actorAdminId: actor.actorAdminId, sizeBytes: Math.min(bytes, 2_147_483_647) },
          });
          handedOff = true;
          const finalZip = zipPath;
          void runDeployment({ env, deploymentId: deployment.id, site, zipPath: finalZip, release, actor }).catch((err) => {
            request.log.error({ err }, "deployment crashed");
          });
          return reply.code(202).send({ deployment_id: deployment.id, release, status: "running" });
        } finally {
          if (!handedOff) {
            unlockSite(id);
            if (zipPath) await rm(dirname(zipPath), { recursive: true, force: true }).catch(() => undefined);
          }
        }
      },
    );
  });
}
