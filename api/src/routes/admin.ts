import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Prisma, StoryStatus } from "@prisma/client";
import { prisma, writeAudit, type Tx } from "../db.js";
import { requireAdmin, generateApiKey, actorOf } from "../auth.js";
import { conflict, notFound, unprocessable } from "../lib/errors.js";
import { assertEditable, assertTransition, storyInclude, toStoryDto } from "../lib/stories.js";
import type { ImageStorage } from "../lib/images.js";
import { attachImagesToStory } from "../lib/story-images.js";
import {
  dispatchDueDeliveries,
  enqueueStoryPublished,
  generateWebhookSecret,
  isUrlAllowed,
} from "../lib/webhooks.js";
import type { Env } from "../config.js";

const idParam = z.object({ id: z.coerce.number().int().positive() });

const categoryBody = z.object({
  code: z.string().trim().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/, "use lowercase letters, digits, - or _"),
  name: z.string().trim().min(1).max(191),
});

const categoryPatchBody = z.object({ name: z.string().trim().min(1).max(191) }).strict();

const agentBody = z.object({
  code: z.string().trim().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/, "use lowercase letters, digits, - or _"),
  name: z.string().trim().min(1).max(191),
});

const consumerBody = z.object({ name: z.string().trim().min(1).max(191) });

const consumerCategoriesBody = z.object({
  category_codes: z.array(z.string().trim().min(1).max(64)).max(200),
});

const apiKeyBody = z
  .object({
    name: z.string().trim().min(1).max(191),
    role: z.enum(["ingest", "consumer"]),
    agent_code: z.string().trim().min(1).max(64).optional(),
    consumer_id: z.number().int().positive().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.role === "ingest" && !v.agent_code) {
      ctx.addIssue({ code: "custom", path: ["agent_code"], message: "required for role ingest" });
    }
    if (v.role === "consumer" && !v.consumer_id) {
      ctx.addIssue({ code: "custom", path: ["consumer_id"], message: "required for role consumer" });
    }
  });

const subscriptionBody = z.object({
  consumer_id: z.number().int().positive(),
  category_code: z.string().trim().min(1).max(64),
  url: z.string().url().max(2048),
  secret: z.string().min(16).max(128).optional(),
});

const storyPatchBody = z
  .object({
    title: z.string().trim().min(1).max(512).optional(),
    body: z.string().trim().min(1).max(100_000).optional(),
    summary: z.string().trim().max(2000).nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
    category_code: z.string().trim().min(1).max(64).optional(),
    /** slug เกมที่จะผูก — ส่ง null เพื่อเคลียร์ */
    related_game_slug: z
      .string()
      .trim()
      .regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "invalid game slug")
      .nullable()
      .optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "nothing to update" });

const reasonBody = z.object({ reason: z.string().trim().max(1000).optional() }).default({});

const addImagesBody = z.object({
  image_urls: z.array(z.string().url().max(2048)).min(1).max(10),
});

const storyListQuery = z.object({
  status: z.enum(["draft", "approved", "published", "rejected"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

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

function parseIdParam(params: unknown): number {
  return parse(idParam, params).id;
}

export function registerAdminRoutes(app: FastifyInstance, deps: { env: Env; storage: ImageStorage }) {
  const viewer = { preHandler: requireAdmin("viewer") };
  const editor = { preHandler: requireAdmin("editor") };
  const adminOnly = { preHandler: requireAdmin("admin") };
  const owner = { preHandler: requireAdmin("owner") };
  const base = deps.env.PUBLIC_BASE_URL;

  // ---------- หมวด / บอท / consumer ----------

  app.post("/v1/admin/categories", adminOnly, async (request, reply) => {
    const body = parse(categoryBody, request.body);
    const exists = await prisma.category.findUnique({ where: { code: body.code } });
    if (exists) throw conflict("duplicate_category", `category '${body.code}' already exists`);
    const category = await prisma.$transaction(async (tx) => {
      const c = await tx.category.create({ data: body });
      await writeAudit(tx, { ...actorOf(request), action: "category.create", entityType: "category", entityId: c.id, detail: body });
      return c;
    });
    return reply.code(201).send(category);
  });

  app.get("/v1/admin/categories", viewer, async () => {
    return prisma.category.findMany({ orderBy: { code: "asc" } });
  });

  // แก้ได้เฉพาะชื่อ — code ใช้อ้างอิงจาก ingest และ consumer จึงแก้ไม่ได้
  app.patch<{ Params: { id: string } }>("/v1/admin/categories/:id", adminOnly, async (request) => {
    const id = parseIdParam(request.params);
    const body = parse(categoryPatchBody, request.body);
    return prisma.$transaction(async (tx) => {
      const c = await tx.category.findUnique({ where: { id } });
      if (!c) throw notFound("category");
      const updated = await tx.category.update({ where: { id }, data: { name: body.name } });
      await writeAudit(tx, {
        ...actorOf(request),
        action: "category.update",
        entityType: "category",
        entityId: id,
        detail: { from: c.name, to: body.name },
      });
      return updated;
    });
  });

  // ลบได้เมื่อไม่มีการอ้างอิงเลย มิฉะนั้นตอบ 409 พร้อมรายละเอียดการใช้งาน
  app.delete<{ Params: { id: string } }>("/v1/admin/categories/:id", adminOnly, async (request, reply) => {
    const id = parseIdParam(request.params);
    await prisma.$transaction(async (tx) => {
      const c = await tx.category.findUnique({ where: { id } });
      if (!c) throw notFound("category");
      const usage = {
        stories: await tx.story.count({ where: { categoryId: id } }),
        raw_items: await tx.rawItem.count({ where: { categoryId: id } }),
        consumer_links: await tx.consumerCategory.count({ where: { categoryId: id } }),
        webhook_subscriptions: await tx.webhookSubscription.count({ where: { categoryId: id } }),
      };
      if (Object.values(usage).some((n) => n > 0)) {
        throw conflict("category_in_use", "category is still in use", usage);
      }
      await tx.category.delete({ where: { id } });
      await writeAudit(tx, {
        ...actorOf(request),
        action: "category.delete",
        entityType: "category",
        entityId: id,
        detail: { code: c.code },
      });
    });
    return reply.code(204).send();
  });

  app.post("/v1/admin/agents", adminOnly, async (request, reply) => {
    const body = parse(agentBody, request.body);
    const exists = await prisma.agent.findUnique({ where: { code: body.code } });
    if (exists) throw conflict("duplicate_agent", `agent '${body.code}' already exists`);
    const agent = await prisma.$transaction(async (tx) => {
      const a = await tx.agent.create({ data: body });
      await writeAudit(tx, { ...actorOf(request), action: "agent.create", entityType: "agent", entityId: a.id, detail: body });
      return a;
    });
    return reply.code(201).send(agent);
  });

  app.post("/v1/admin/consumers", adminOnly, async (request, reply) => {
    const body = parse(consumerBody, request.body);
    const consumer = await prisma.$transaction(async (tx) => {
      const c = await tx.consumer.create({ data: body });
      await writeAudit(tx, { ...actorOf(request), action: "consumer.create", entityType: "consumer", entityId: c.id, detail: body });
      return c;
    });
    return reply.code(201).send(consumer);
  });

  // ตั้งชุดหมวดที่ consumer อ่านได้ (แทนที่ของเดิมทั้งหมด)
  app.put<{ Params: { id: string } }>("/v1/admin/consumers/:id/categories", adminOnly, async (request) => {
    const consumerId = parseIdParam(request.params);
    const body = parse(consumerCategoriesBody, request.body);
    const consumer = await prisma.consumer.findUnique({ where: { id: consumerId } });
    if (!consumer) throw notFound("consumer");

    const categories = await prisma.category.findMany({ where: { code: { in: body.category_codes } } });
    const missing = body.category_codes.filter((c) => !categories.some((x) => x.code === c));
    if (missing.length > 0) throw unprocessable("unknown category codes", { missing });

    await prisma.$transaction(async (tx) => {
      await tx.consumerCategory.deleteMany({ where: { consumerId } });
      if (categories.length > 0) {
        await tx.consumerCategory.createMany({
          data: categories.map((c) => ({ consumerId, categoryId: c.id })),
        });
      }
      await writeAudit(tx, {
        ...actorOf(request),
        action: "consumer.set_categories",
        entityType: "consumer",
        entityId: consumerId,
        detail: { category_codes: body.category_codes },
      });
    });
    return { consumer_id: consumerId, category_codes: body.category_codes };
  });

  // ---------- API keys ----------

  // คืน key แบบ plaintext ครั้งเดียว หลังจากนั้นเก็บเฉพาะ hash
  app.post("/v1/admin/api-keys", owner, async (request, reply) => {
    const body = parse(apiKeyBody, request.body);

    let agentId: number | null = null;
    if (body.role === "ingest") {
      const agent = await prisma.agent.findUnique({ where: { code: body.agent_code! } });
      if (!agent) throw notFound("agent");
      agentId = agent.id;
    }
    let consumerId: number | null = null;
    if (body.role === "consumer") {
      const consumer = await prisma.consumer.findUnique({ where: { id: body.consumer_id! } });
      if (!consumer) throw notFound("consumer");
      consumerId = consumer.id;
    }

    const { plaintext, hash } = generateApiKey();
    const key = await prisma.$transaction(async (tx) => {
      const k = await tx.apiKey.create({
        data: { name: body.name, role: body.role, keyHash: hash, agentId, consumerId },
      });
      await writeAudit(tx, {
        ...actorOf(request),
        action: "api_key.create",
        entityType: "api_key",
        entityId: k.id,
        detail: { role: body.role, agent_id: agentId, consumer_id: consumerId },
      });
      return k;
    });
    return reply.code(201).send({
      id: key.id,
      name: key.name,
      role: key.role,
      api_key: plaintext,
      note: "แสดงครั้งเดียว กรุณาเก็บไว้ในที่ปลอดภัย",
    });
  });

  app.post<{ Params: { id: string } }>("/v1/admin/api-keys/:id/revoke", owner, async (request) => {
    const id = parseIdParam(request.params);
    const key = await prisma.apiKey.findUnique({ where: { id } });
    if (!key) throw notFound("api key");
    if (key.revokedAt) return { id, revoked_at: key.revokedAt.toISOString() };
    const revokedAt = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.apiKey.update({ where: { id }, data: { revokedAt } });
      await writeAudit(tx, { ...actorOf(request), action: "api_key.revoke", entityType: "api_key", entityId: id });
    });
    return { id, revoked_at: revokedAt.toISOString() };
  });

  // ---------- webhook ----------

  app.post("/v1/admin/webhook-subscriptions", adminOnly, async (request, reply) => {
    const body = parse(subscriptionBody, request.body);
    if (!isUrlAllowed(body.url, deps.env.webhookAllowedDomains)) {
      throw unprocessable("url host is not in WEBHOOK_ALLOWED_DOMAINS (or must be https)");
    }
    const consumer = await prisma.consumer.findUnique({ where: { id: body.consumer_id } });
    if (!consumer) throw notFound("consumer");
    const category = await prisma.category.findUnique({ where: { code: body.category_code } });
    if (!category) throw unprocessable(`unknown category '${body.category_code}'`);

    const secret = body.secret ?? generateWebhookSecret();
    const sub = await prisma.$transaction(async (tx) => {
      const s = await tx.webhookSubscription.create({
        data: { consumerId: consumer.id, categoryId: category.id, url: body.url, secret },
      });
      await writeAudit(tx, {
        ...actorOf(request),
        action: "webhook_subscription.create",
        entityType: "webhook_subscription",
        entityId: s.id,
        detail: { consumer_id: consumer.id, category: category.code, url: body.url },
      });
      return s;
    });
    return reply.code(201).send({
      id: sub.id,
      consumer_id: sub.consumerId,
      category: category.code,
      url: sub.url,
      // ใช้ตรวจลายเซ็นที่ฝั่งผู้รับ — แสดงเฉพาะตอนสร้าง
      secret,
    });
  });

  app.get("/v1/admin/webhook-deliveries", viewer, async (request) => {
    const q = parse(
      z.object({
        status: z.enum(["pending", "delivered", "failed"]).optional(),
        limit: z.coerce.number().int().min(1).max(200).default(50),
      }),
      request.query,
    );
    const rows = await prisma.webhookDelivery.findMany({
      where: q.status ? { status: q.status } : {},
      orderBy: { id: "desc" },
      take: q.limit,
    });
    return rows.map((d) => ({
      id: d.id,
      subscription_id: d.subscriptionId,
      story_id: d.storyId,
      status: d.status,
      attempts: d.attempts,
      next_attempt_at: d.nextAttemptAt.toISOString(),
      response_status: d.responseStatus,
      last_error: d.lastError,
      delivered_at: d.deliveredAt?.toISOString() ?? null,
    }));
  });

  app.post<{ Params: { id: string } }>("/v1/admin/webhook-deliveries/:id/retry", adminOnly, async (request) => {
    const id = parseIdParam(request.params);
    const d = await prisma.webhookDelivery.findUnique({ where: { id } });
    if (!d) throw notFound("delivery");
    if (d.status !== "failed") throw conflict("invalid_state", "only failed deliveries can be retried", { status: d.status });
    await prisma.$transaction(async (tx) => {
      await tx.webhookDelivery.update({
        where: { id },
        data: { status: "pending", attempts: 0, nextAttemptAt: new Date(), lastError: null },
      });
      await writeAudit(tx, { ...actorOf(request), action: "webhook_delivery.retry", entityType: "webhook_delivery", entityId: id });
    });
    // ส่งทันทีหนึ่งรอบ (best-effort) — รอบปกติจะหยิบไปส่งต่ออยู่แล้ว
    dispatchDueDeliveries(deps.env.webhookAllowedDomains).catch(() => undefined);
    return { id, status: "pending" };
  });

  // ---------- ข่าว (review) ----------

  app.get("/v1/admin/stories", viewer, async (request) => {
    const q = parse(storyListQuery, request.query);
    const stories = await prisma.story.findMany({
      where: q.status ? { status: q.status } : {},
      include: storyInclude,
      orderBy: { id: "desc" },
      take: q.limit,
    });
    return stories.map((s) => toStoryDto(s, base));
  });

  app.get<{ Params: { id: string } }>("/v1/admin/stories/:id", viewer, async (request) => {
    const id = parseIdParam(request.params);
    const story = await prisma.story.findUnique({
      where: { id },
      include: {
        ...storyInclude,
        rawItems: {
          select: { id: true, agentId: true, externalId: true, sourceName: true, sourceUrl: true, createdAt: true },
          orderBy: { id: "asc" },
        },
      },
    });
    if (!story) throw notFound("story");
    // ต้นฉบับ = raw item แรกที่สร้างข่าวนี้ ใช้เป็นฐานของ diff ในหน้า review
    const first = await prisma.rawItem.findFirst({ where: { storyId: id }, orderBy: { id: "asc" } });
    return {
      ...toStoryDto(story, base),
      original: first
        ? {
            raw_item_id: first.id,
            title: first.title,
            body: first.body,
            summary: first.summary,
            source_name: first.sourceName,
            source_url: first.sourceUrl,
            published_at: first.publishedAt?.toISOString() ?? null,
          }
        : null,
      merged_raw_items: Math.max(0, story.rawItems.length - 1),
      raw_items: story.rawItems.map((r) => ({
        id: r.id,
        agent_id: r.agentId,
        external_id: r.externalId,
        source_name: r.sourceName,
        source_url: r.sourceUrl,
        created_at: r.createdAt.toISOString(),
      })),
    };
  });

  // แก้ได้เฉพาะตอนยังเป็น draft
  app.patch<{ Params: { id: string } }>("/v1/admin/stories/:id", editor, async (request) => {
    const id = parseIdParam(request.params);
    const patch = parse(storyPatchBody, request.body);

    return prisma.$transaction(async (tx) => {
      const current = await tx.story.findUnique({ where: { id } });
      if (!current) throw notFound("story");
      assertEditable(current.status);

      let categoryId: number | undefined;
      if (patch.category_code !== undefined) {
        const c = await tx.category.findUnique({ where: { code: patch.category_code } });
        if (!c) throw unprocessable(`unknown category '${patch.category_code}'`);
        categoryId = c.id;
      }

      let relatedGameId: number | null | undefined;
      if (patch.related_game_slug !== undefined) {
        if (patch.related_game_slug === null) {
          relatedGameId = null;
        } else {
          const g = await tx.game.findUnique({ where: { slug: patch.related_game_slug }, select: { id: true } });
          if (!g) throw unprocessable(`unknown related_game_slug '${patch.related_game_slug}'`);
          relatedGameId = g.id;
        }
      }

      const data: Prisma.StoryUpdateInput = {};
      if (patch.title !== undefined) data.title = patch.title;
      if (patch.body !== undefined) data.body = patch.body;
      if (patch.summary !== undefined) data.summary = patch.summary;
      if (patch.tags !== undefined) data.tags = patch.tags;
      if (categoryId !== undefined) data.category = { connect: { id: categoryId } };
      if (relatedGameId === null) data.relatedGame = { disconnect: true };
      else if (relatedGameId !== undefined) data.relatedGame = { connect: { id: relatedGameId } };

      await tx.story.update({ where: { id }, data });
      await writeAudit(tx, {
        ...actorOf(request),
        action: "story.update",
        entityType: "story",
        entityId: id,
        detail: { fields: Object.keys(patch) },
      });
      return loadStoryDto(tx, id, base);
    });
  });

  app.post<{ Params: { id: string } }>("/v1/admin/stories/:id/approve", editor, async (request) => {
    const id = parseIdParam(request.params);
    return prisma.$transaction(async (tx) => {
      const current = await lockStory(tx, id);
      assertTransition(current.status, "approve");
      await tx.story.update({
        where: { id },
        data: { status: "approved", approvedAt: new Date(), approvedByKeyId: request.auth!.keyId, approvedByAdminId: request.auth!.adminId },
      });
      await writeAudit(tx, { ...actorOf(request), action: "story.approve", entityType: "story", entityId: id });
      return loadStoryDto(tx, id, base);
    });
  });

  app.post<{ Params: { id: string } }>("/v1/admin/stories/:id/reject", editor, async (request) => {
    const id = parseIdParam(request.params);
    const body = parse(reasonBody, request.body);
    return prisma.$transaction(async (tx) => {
      const current = await lockStory(tx, id);
      assertTransition(current.status, "reject");
      await tx.story.update({ where: { id }, data: { status: "rejected" } });
      await writeAudit(tx, {
        ...actorOf(request),
        action: "story.reject",
        entityType: "story",
        entityId: id,
        detail: body.reason ? { reason: body.reason } : undefined,
      });
      return loadStoryDto(tx, id, base);
    });
  });

  // เผยแพร่: ต้องอนุมัติก่อน และสร้าง webhook delivery ตามหมวด
  app.post<{ Params: { id: string } }>("/v1/admin/stories/:id/publish", editor, async (request) => {
    const id = parseIdParam(request.params);
    const allowed = deps.env.webhookAllowedDomains;
    return prisma.$transaction(async (tx) => {
      const current = await lockStory(tx, id);
      assertTransition(current.status, "publish");
      const publishedAt = new Date();
      await tx.story.update({ where: { id }, data: { status: "published", publishedAt } });

      const dto = await loadStoryDto(tx, id, base);
      const enqueued = await enqueueStoryPublished(
        tx,
        { id, categoryId: current.categoryId },
        { event: "story.published", delivered_at: publishedAt.toISOString(), story: dto },
        allowed,
      );
      await writeAudit(tx, {
        ...actorOf(request),
        action: "story.publish",
        entityType: "story",
        entityId: id,
        detail: { webhook_deliveries_enqueued: enqueued },
      });
      return { ...dto, webhook_deliveries_enqueued: enqueued };
    });
  });

  // คืนจากเผยแพร่ → อนุมัติแล้ว: หายจาก feed ของ consumer ทันที แต่ยังอยู่คิวรอเผยแพร่
  app.post<{ Params: { id: string } }>("/v1/admin/stories/:id/unpublish", editor, async (request) => {
    const id = parseIdParam(request.params);
    return prisma.$transaction(async (tx) => {
      const current = await lockStory(tx, id);
      assertTransition(current.status, "unpublish");
      await tx.story.update({ where: { id }, data: { status: "approved", publishedAt: null } });
      await writeAudit(tx, { ...actorOf(request), action: "story.unpublish", entityType: "story", entityId: id });
      return loadStoryDto(tx, id, base);
    });
  });

  // เพิ่มรูปให้ story ที่ยังเป็น draft (ใช้กับข่าวเดิมที่เข้ามาโดยไม่มีรูป)
  // ไม่ดาวน์โหลดซ้ำ: URL ที่ผูกแล้วถูกข้ามก่อนดาวน์โหลด, เนื้อไฟล์ซ้ำถูกข้ามหลังดาวน์โหลด
  app.post<{ Params: { id: string } }>("/v1/admin/stories/:id/images", editor, async (request) => {
    const id = parseIdParam(request.params);
    const body = parse(addImagesBody, request.body);
    const result = await attachImagesToStory({
      storyId: id,
      urls: body.image_urls,
      storage: deps.storage,
      maxBytes: deps.env.IMAGE_MAX_BYTES,
      actor: { actorKeyId: request.auth!.keyId, actorAdminId: request.auth!.adminId },
      action: "story.add_images",
    });
    const dto = await prisma.story.findUnique({ where: { id }, include: storyInclude });
    if (!dto) throw notFound("story");
    return { ...toStoryDto(dto, base), images_added: result.images_added, images_skipped: result.images_skipped, images_failed: result.images_failed };
  });
}

/** อ่าน story พร้อมล็อกแถว (SELECT ... FOR UPDATE) กันการเปลี่ยนสถานะพร้อมกัน */
async function lockStory(tx: Tx, id: number): Promise<{ status: StoryStatus; categoryId: number | null }> {
  const rows = await tx.$queryRaw<{ status: StoryStatus; categoryId: number | null }[]>`
    SELECT status, categoryId FROM Story WHERE id = ${id} FOR UPDATE
  `;
  const row = rows[0];
  if (!row) throw notFound("story");
  return row;
}

async function loadStoryDto(tx: Tx, id: number, base: string) {
  const story = await tx.story.findUnique({ where: { id }, include: storyInclude });
  if (!story) throw notFound("story");
  return toStoryDto(story, base);
}