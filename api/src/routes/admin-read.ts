import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { requireAdmin } from "../auth.js";
import { notFound } from "../lib/errors.js";
import { iso, parse } from "../lib/validate.js";
import type { Env } from "../config.js";

/**
 * endpoint อ่านอย่างเดียวสำหรับหลังบ้านแอดมิน (ไม่แก้ schema, ไม่เปลี่ยนพฤติกรรม ingest/webhook)
 * ไม่ส่ง keyHash, secret ของ subscription หรือเนื้อหาของ payload ออกไป
 */

  const viewer = { preHandler: requireAdmin("viewer") };
  const editor = { preHandler: requireAdmin("editor") };
  const adminOnly = { preHandler: requireAdmin("admin") };
  const owner = { preHandler: requireAdmin("owner") };
const DAY_MS = 24 * 60 * 60 * 1000;
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;

const cursorList = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.coerce.number().int().positive().optional(),
});

const smallList = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

function nextCursor<T extends { id: number }>(rows: T[], limit: number): number | null {
  return rows.length === limit ? (rows[rows.length - 1]?.id ?? null) : null;
}

export function registerAdminReadRoutes(app: FastifyInstance, deps: { env: Env }) {
  // ---------- บอท / consumer / key / subscription ----------

  app.get("/v1/admin/agents", adminOnly, async () => {
    const rows = await prisma.agent.findMany({ orderBy: { id: "asc" } });
    return rows.map((a) => ({ id: a.id, code: a.code, name: a.name, created_at: iso(a.createdAt) }));
  });

  app.get("/v1/admin/consumers", adminOnly, async () => {
    const rows = await prisma.consumer.findMany({
      orderBy: { id: "asc" },
      include: {
        categories: { include: { category: { select: { code: true } } } },
        apiKeys: { select: { revokedAt: true } },
      },
    });
    return rows.map((c) => ({
      id: c.id,
      name: c.name,
      created_at: iso(c.createdAt),
      category_codes: c.categories.map((x) => x.category.code).sort(),
      active_key_count: c.apiKeys.filter((k) => !k.revokedAt).length,
    }));
  });

  app.get("/v1/admin/api-keys", owner, async (request) => {
    const q = parse(
      smallList.extend({ status: z.enum(["active", "revoked", "all"]).default("all") }),
      request.query,
    );
    const where: Prisma.ApiKeyWhereInput =
      q.status === "active" ? { revokedAt: null } : q.status === "revoked" ? { revokedAt: { not: null } } : {};
    const rows = await prisma.apiKey.findMany({
      where,
      orderBy: { id: "desc" },
      take: q.limit,
      // keyHash ไม่ถูกเลือกเด็ดขาด
      select: {
        id: true,
        name: true,
        role: true,
        createdAt: true,
        lastUsedAt: true,
        revokedAt: true,
        consumerId: true,
        agent: { select: { code: true } },
      },
    });
    return rows.map((k) => ({
      id: k.id,
      name: k.name,
      role: k.role,
      agent_code: k.agent?.code ?? null,
      consumer_id: k.consumerId,
      created_at: iso(k.createdAt),
      last_used_at: iso(k.lastUsedAt),
      revoked_at: iso(k.revokedAt),
    }));
  });

  app.get("/v1/admin/webhook-subscriptions", viewer, async (request) => {
    const q = parse(smallList, request.query);
    const subs = await prisma.webhookSubscription.findMany({
      orderBy: { id: "desc" },
      take: q.limit,
      // secret ไม่ถูกเลือก (แสดงเฉพาะตอนสร้าง)
      select: {
        id: true,
        consumerId: true,
        url: true,
        active: true,
        createdAt: true,
        consumer: { select: { name: true } },
        category: { select: { code: true } },
      },
    });
    const ids = subs.map((s) => s.id);
    const failed = ids.length
      ? await prisma.webhookDelivery.groupBy({
          by: ["subscriptionId"],
          where: { status: "failed", subscriptionId: { in: ids } },
          _count: { _all: true },
        })
      : [];
    const failedBy = new Map(failed.map((f) => [f.subscriptionId, f._count._all]));
    return subs.map((s) => ({
      id: s.id,
      consumer_id: s.consumerId,
      consumer_name: s.consumer.name,
      category: s.category.code,
      url: s.url,
      active: s.active,
      created_at: iso(s.createdAt),
      failed_deliveries: failedBy.get(s.id) ?? 0,
    }));
  });

  // ---------- raw items / ingestion / รูป / audit ----------

  app.get("/v1/admin/raw-items", viewer, async (request) => {
    const q = parse(
      cursorList.extend({
        agent_code: z.string().trim().min(1).max(64).optional(),
        story_status: z.enum(["draft", "approved", "published", "rejected"]).optional(),
        category: z.string().trim().min(1).max(64).optional(),
        q: z.string().trim().min(1).max(200).optional(),
      }),
      request.query,
    );
    const where: Prisma.RawItemWhereInput = {
      ...(q.cursor ? { id: { lt: q.cursor } } : {}),
      ...(q.agent_code ? { agent: { code: q.agent_code } } : {}),
      ...(q.story_status ? { story: { is: { status: q.story_status } } } : {}),
      ...(q.category ? { category: { is: { code: q.category } } } : {}),
      ...(q.q ? { title: { contains: q.q } } : {}),
    };
    const rows = await prisma.rawItem.findMany({
      where,
      orderBy: { id: "desc" },
      take: q.limit,
      select: {
        id: true,
        externalId: true,
        sourceName: true,
        sourceUrl: true,
        title: true,
        language: true,
        publishedAt: true,
        createdAt: true,
        storyId: true,
        agent: { select: { code: true } },
        category: { select: { code: true } },
        story: { select: { status: true } },
      },
    });
    return {
      items: rows.map((r) => ({
        id: r.id,
        agent_code: r.agent.code,
        external_id: r.externalId,
        source_name: r.sourceName,
        source_url: r.sourceUrl,
        title: r.title,
        language: r.language,
        category: r.category?.code ?? null,
        published_at: iso(r.publishedAt),
        created_at: iso(r.createdAt),
        story_id: r.storyId,
        story_status: r.story?.status ?? null,
      })),
      next_cursor: nextCursor(rows, q.limit),
    };
  });

  app.get<{ Params: { id: string } }>("/v1/admin/raw-items/:id", viewer, async (request) => {
    const id = Number(request.params.id);
    const r = await prisma.rawItem.findUnique({
      where: { id },
      include: { agent: { select: { code: true } }, category: { select: { code: true } } },
    });
    if (!r) throw notFound("raw item");
    return {
      id: r.id,
      agent_code: r.agent.code,
      external_id: r.externalId,
      source_name: r.sourceName,
      source_url: r.sourceUrl,
      title: r.title,
      body: r.body,
      summary: r.summary,
      tags: (r.tags as string[]) ?? [],
      language: r.language,
      category: r.category?.code ?? null,
      image_urls: (r.imageUrls as string[]) ?? [],
      published_at: iso(r.publishedAt),
      created_at: iso(r.createdAt),
      story_id: r.storyId,
    };
  });

  app.get("/v1/admin/images", editor, async (request) => {
    const q = parse(cursorList, request.query);
    const rows = await prisma.image.findMany({
      where: q.cursor ? { id: { lt: q.cursor } } : {},
      orderBy: { id: "desc" },
      take: q.limit,
      include: { story: { select: { title: true, status: true } } },
    });
    return {
      items: rows.map((i) => ({
        id: i.id,
        story_id: i.storyId,
        story_title: i.story.title,
        story_status: i.story.status,
        url: `${deps.env.PUBLIC_BASE_URL}/storage/images/${i.storageKey}`,
        mime: i.mime,
        width: i.width,
        height: i.height,
        bytes: i.bytes,
        source_url: i.sourceUrl,
        created_at: iso(i.createdAt),
      })),
      next_cursor: nextCursor(rows, q.limit),
    };
  });

  app.get("/v1/admin/audit-logs", editor, async (request) => {
    const q = parse(
      cursorList.extend({
        entity_type: z.string().trim().min(1).max(32).optional(),
        action: z.string().trim().min(1).max(64).optional(),
        action_prefix: z.string().trim().min(1).max(64).optional(),
      }),
      request.query,
    );
    const auth = request.auth!;
    // editor เห็นเฉพาะรายการที่ตัวเองทำ (สเปก §4.3 "ของตัวเอง")
    const ownOnly = auth.adminRole === "editor" && auth.adminId !== null;
    const where: Prisma.AuditLogWhereInput = {
      ...(ownOnly ? { actorAdminId: auth.adminId } : {}),
      ...(q.cursor ? { id: { lt: q.cursor } } : {}),
      ...(q.entity_type ? { entityType: q.entity_type } : {}),
      ...(q.action ? { action: q.action } : {}),
      ...(q.action_prefix ? { action: { startsWith: q.action_prefix } } : {}),
    };
    const rows = await prisma.auditLog.findMany({
      where,
      orderBy: { id: "desc" },
      take: q.limit,
      include: { actor: { select: { name: true } }, actorAdmin: { select: { name: true } } },
    });
    return {
      items: rows.map((a) => ({
        id: a.id,
        actor_key_id: a.actorKeyId,
        actor_admin_id: a.actorAdminId,
        actor_name: a.actor?.name ?? a.actorAdmin?.name ?? null,
        action: a.action,
        entity_type: a.entityType,
        entity_id: a.entityId,
        detail: a.detail ?? null,
        created_at: iso(a.createdAt),
      })),
      next_cursor: nextCursor(rows, q.limit),
    };
  });

  // ---------- ตัวเลขสรุป ----------

  /**
   * badge ของ sidebar (สเปก §4.4)
   * - rawPending: raw item ที่ story ยังเป็น draft (รอตรวจ) — ค่านิยามตัดสินเอง ⚑ OPEN
   * - reviewQueue: story สถานะ draft
   * - failed / webhookFailures: delivery ที่ failed (ingest failure ไม่ได้เก็บไว้ จึงไม่รวม)
   */
  app.get("/v1/admin/nav-counts", viewer, async () => {
    const [rawPending, reviewQueue, webhookFailures] = await Promise.all([
      prisma.rawItem.count({ where: { story: { is: { status: "draft" } } } }),
      prisma.story.count({ where: { status: "draft" } }),
      prisma.webhookDelivery.count({ where: { status: "failed" } }),
    ]);
    return {
      rawPending,
      reviewQueue,
      failed: webhookFailures,
      webhookFailures,
    };
  });

  app.get("/v1/admin/dashboard", viewer, async (request) => {
    const q = parse(z.object({ range: z.enum(["today", "7d"]).default("today") }), request.query);
    const now = Date.now();
    // "วันนี้" = เริ่มต้นวันตามเวลาไทย (UTC+7)
    const bkkDayStart = (() => {
      const d = new Date(now + BANGKOK_OFFSET_MS);
      d.setUTCHours(0, 0, 0, 0);
      return d.getTime() - BANGKOK_OFFSET_MS;
    })();
    const since = new Date(q.range === "7d" ? now - 7 * DAY_MS : bkkDayStart);

    const [draftStories, rawItems, duplicates, webhookFailed, recentStories, staleKeys] = await Promise.all([
      prisma.story.count({ where: { status: "draft" } }),
      prisma.rawItem.count({ where: { createdAt: { gte: since } } }),
      prisma.auditLog.count({ where: { action: "ingest.merge_into_story", createdAt: { gte: since } } }),
      prisma.webhookDelivery.count({ where: { status: "failed" } }),
      prisma.story.findMany({
        orderBy: { updatedAt: "desc" },
        take: 10,
        select: { id: true, title: true, status: true, updatedAt: true },
      }),
      // "API key ต้องดู": ยังไม่ถูกเพิกถอน และไม่ได้ใช้เกิน 30 วัน (หรือไม่เคยใช้เลย) — ค่านิยามตัดสินเอง ⚑ OPEN
      prisma.apiKey.count({
        where: {
          revokedAt: null,
          OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: new Date(now - 30 * DAY_MS) } }],
        },
      }),
    ]);

    return {
      range: q.range,
      since: since.toISOString(),
      kpi: {
        draft_stories: draftStories,
        raw_items: rawItems,
        duplicates_merged: duplicates,
        // ingest ที่ล้มเหลวไม่ได้เก็บไว้ใน DB จึงยังไม่มีตัวเลข
        ingest_failed_24h: null,
        webhook_failed: webhookFailed,
        api_keys_attention: staleKeys,
      },
      recent_stories: recentStories.map((s) => ({
        id: s.id,
        title: s.title,
        status: s.status,
        at: s.updatedAt.toISOString(),
      })),
    };
  });

  /**
   * สุขภาพระบบ (สเปก §5) — backend เป็นคนคำนวณ status
   * เกณฑ์ (ค่าเริ่มต้น ⚑ OPEN): webhook สำเร็จ < 90% จากอย่างน้อย 10 รายการใน 24 ชม.,
   * คิว retry ค้าง > 100, หรือบอทที่เคยมีอยู่ไม่ ingest เกิน 24 ชม.
   */
  app.get("/v1/admin/health", adminOnly, async (_request, reply) => {
    const thresholds = { webhook_success_min: 0.9, webhook_min_sample: 10, retry_backlog_max: 100, agent_silence_hours: 24 };
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      return reply.code(503).send({ status: "down", db: "unreachable", thresholds });
    }

    const since = new Date(Date.now() - DAY_MS);
    const [delivered, failed, backlog, imageBytes, agents] = await Promise.all([
      prisma.webhookDelivery.count({ where: { status: "delivered", createdAt: { gte: since } } }),
      prisma.webhookDelivery.count({ where: { status: "failed", createdAt: { gte: since } } }),
      prisma.webhookDelivery.count({ where: { status: "pending", attempts: { gt: 0 } } }),
      prisma.image.aggregate({ _sum: { bytes: true } }),
      prisma.agent.findMany({
        orderBy: { id: "asc" },
        select: { code: true, name: true, rawItems: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } } },
      }),
    ]);

    const total = delivered + failed;
    const successRate = total >= thresholds.webhook_min_sample ? delivered / total : null;
    const agentChecks = agents.map((a) => {
      const last = a.rawItems[0]?.createdAt ?? null;
      const stale = !last || last.getTime() < Date.now() - thresholds.agent_silence_hours * 60 * 60 * 1000;
      return { code: a.code, name: a.name, last_ingest_at: iso(last), stale };
    });

    const degraded =
      (successRate !== null && successRate < thresholds.webhook_success_min) ||
      backlog > thresholds.retry_backlog_max ||
      agentChecks.some((a) => a.stale);

    return {
      status: degraded ? "degraded" : "ok",
      db: "ok",
      checks: {
        webhook_success_rate_24h: successRate,
        webhook_sample_24h: total,
        retry_backlog: backlog,
        image_storage_bytes: imageBytes._sum.bytes ?? 0,
        agents: agentChecks,
      },
      thresholds,
    };
  });
}
