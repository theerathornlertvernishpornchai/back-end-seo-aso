import type { StoryStatus } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma, writeAudit } from "../db.js";
import { requireRole } from "../auth.js";
import { conflict, forbidden, notFound, unprocessable } from "../lib/errors.js";
import { fetchAndStoreImages, type ImageFailure, type ImageStorage, type StoredImage } from "../lib/images.js";
import { GAME_SLUG_RE } from "../lib/games.js";
import { assertEditable, canMergeBody, findMatchingStory, mergeBody, planMetadataFill } from "../lib/stories.js";
import { attachImagesToStory } from "../lib/story-images.js";
import { contentHash, normalizeUrl, sha256Hex } from "../lib/text.js";
import type { Env } from "../config.js";

export const ingestSchema = z.object({
  title: z.string().trim().min(1).max(512),
  body: z.string().trim().min(1).max(100_000),
  summary: z.string().trim().max(2000).optional(),
  image_urls: z.array(z.string().url().max(2048)).max(10).default([]),
  source_name: z.string().trim().min(1).max(191),
  source_url: z.string().url().max(2048),
  published_at: z.iso.datetime({ offset: true }),
  category: z.string().trim().min(1).max(64),
  tags: z.array(z.string().trim().min(1).max(64)).max(20).default([]),
  language: z.string().trim().min(2).max(16).default("th"),
  agent_id: z.string().trim().min(1).max(64),
  external_id: z.string().trim().min(1).max(191),
  /** slug เกมที่มีในระบบแล้ว — ใช้ทำข่าวเกม / SEO ให้เว็บเกมดึงผ่าน /v1/game-news */
  related_game_slug: z
    .string()
    .trim()
    .regex(GAME_SLUG_RE, "invalid game slug")
    .optional(),
});

export type IngestInput = z.infer<typeof ingestSchema>;

export const ingestImagesSchema = z.object({
  external_id: z.string().trim().min(1).max(191),
  image_urls: z.array(z.string().url().max(2048)).min(1).max(10),
});

export const ingestMetadataSchema = z
  .object({
    external_id: z.string().trim().min(1).max(191),
    summary: z.string().trim().min(1).max(2000).optional(),
    tags: z.array(z.string().trim().min(1).max(64)).min(1).max(20).optional(),
  })
  .refine((v) => v.summary !== undefined || v.tags !== undefined, {
    message: "provide summary and/or tags",
  });

export function registerIngestRoutes(app: FastifyInstance, deps: { env: Env; storage: ImageStorage }) {
  // เติมสรุป/แท็กให้ข่าวที่บอทนี้ส่งมาแล้ว (ระบุด้วย external_id เดิม) ใช้กับข่าวที่ยังเป็น draft เท่านั้น
  // เติมเฉพาะช่องที่ยังว่าง ไม่เขียนทับค่าที่มีอยู่ (รวมถึงที่คนแก้ในแอดมิน) และไม่แตะ raw item ต้นฉบับ
  app.post("/v1/ingest/metadata", { preHandler: requireRole("ingest") }, async (request, reply) => {
    const auth = request.auth!;

    const parsed = ingestMetadataSchema.safeParse(request.body);
    if (!parsed.success) {
      throw unprocessable(
        "validation failed",
        parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      );
    }
    const input = parsed.data;

    const raw = await prisma.rawItem.findUnique({
      where: { agentId_externalId: { agentId: auth.agentId!, externalId: input.external_id } },
      select: { storyId: true },
    });
    if (!raw?.storyId) throw notFound("raw item");
    const storyId = raw.storyId;

    const result = await prisma.$transaction(async (tx) => {
      // ล็อกแถวเพื่อไม่ให้ชนกับการอนุมัติ/แก้ไขในแอดมินที่เกิดพร้อมกัน
      const rows = await tx.$queryRaw<{ status: StoryStatus }[]>`
        SELECT status FROM Story WHERE id = ${storyId} FOR UPDATE
      `;
      const row = rows[0];
      if (!row) throw notFound("story");
      assertEditable(row.status);

      const story = await tx.story.findUniqueOrThrow({
        where: { id: storyId },
        select: { summary: true, tags: true },
      });
      const plan = planMetadataFill(story, input);

      if (plan.updated.length > 0) {
        await tx.story.update({ where: { id: storyId }, data: plan.data });
        await writeAudit(tx, {
          actorKeyId: auth.keyId,
          action: "ingest.fill_metadata",
          entityType: "story",
          entityId: storyId,
          detail: { updated: plan.updated, skipped: plan.skipped.map((s) => s.field) },
        });
      }

      return { story_id: storyId, story_status: row.status, updated: plan.updated, skipped: plan.skipped };
    });

    return reply.code(200).send(result);
  });

  // เพิ่มรูปให้ข่าวที่บอทนี้ส่งมาแล้ว (ระบุด้วย external_id เดิม) ใช้กับข่าวที่ยังเป็น draft เท่านั้น
  // จำกัดให้แตะได้เฉพาะ story ที่มี raw item ของ agent นี้ จึงไม่กระทบข่าวของบอทอื่น
  app.post(
    "/v1/ingest/images",
    { preHandler: requireRole("ingest") },
    async (request, reply) => {
      const auth = request.auth!;

      const parsed = ingestImagesSchema.safeParse(request.body);
      if (!parsed.success) {
        throw unprocessable(
          "validation failed",
          parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        );
      }

      const raw = await prisma.rawItem.findUnique({
        where: { agentId_externalId: { agentId: auth.agentId!, externalId: parsed.data.external_id } },
        select: { storyId: true },
      });
      if (!raw?.storyId) throw notFound("raw item");

      const result = await attachImagesToStory({
        storyId: raw.storyId,
        urls: parsed.data.image_urls,
        storage: deps.storage,
        maxBytes: deps.env.IMAGE_MAX_BYTES,
        actor: { actorKeyId: auth.keyId, actorAdminId: null },
        action: "ingest.add_images",
      });
      return reply.code(200).send(result);
    },
  );

  app.post(
    "/v1/ingest",
    { preHandler: requireRole("ingest"), bodyLimit: 2 * 1024 * 1024 },
    async (request, reply) => {
      const auth = request.auth!;

      const parsed = ingestSchema.safeParse(request.body);
      if (!parsed.success) {
        throw unprocessable(
          "validation failed",
          parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        );
      }
      const input = parsed.data;

      if (auth.agentCode !== input.agent_id) {
        throw forbidden("agent_id does not match the API key");
      }

      const category = await prisma.category.findUnique({ where: { code: input.category } });
      if (!category) throw unprocessable(`unknown category '${input.category}'`);

      let relatedGameId: number | null = null;
      if (input.related_game_slug) {
        const game = await prisma.game.findUnique({
          where: { slug: input.related_game_slug },
          select: { id: true },
        });
        if (!game) throw unprocessable(`unknown related_game_slug '${input.related_game_slug}'`);
        relatedGameId = game.id;
      }

      let normalizedUrl: string;
      try {
        normalizedUrl = normalizeUrl(input.source_url);
      } catch {
        throw unprocessable("source_url must be an http(s) URL");
      }
      const publishedAt = new Date(input.published_at);
      if (Number.isNaN(publishedAt.getTime())) throw unprocessable("published_at is invalid");

      const existing = await prisma.rawItem.findUnique({
        where: { agentId_externalId: { agentId: auth.agentId!, externalId: input.external_id } },
        select: { id: true, storyId: true },
      });
      if (existing) {
        throw conflict("duplicate_external_id", "this external_id was already ingested by this agent", {
          raw_item_id: existing.id,
          story_id: existing.storyId,
        });
      }

      const hashes = {
        normalizedUrlHash: sha256Hex(normalizedUrl),
        contentHash: contentHash(input.title, input.body),
      };

      // ถ้าข่าวนี้จะรวมเข้า story ที่ approved/published จะไม่ดาวน์โหลดรูปเลย (ล็อกรูปตาม SPEC ข้อ 5)
      // ตรวจล่วงหน้านอก transaction เพื่อไม่ให้เขียนไฟล์ที่ไม่จำเป็น; ใน transaction ยังตรวจสถานะซ้ำก่อนผูกรูปจริง
      const preMatch = await findMatchingStory(prisma, { ...hashes, title: input.title });
      const preStatus = preMatch
        ? (await prisma.story.findUnique({ where: { id: preMatch.storyId }, select: { status: true } }))?.status
        : undefined;
      const imagesLocked = preStatus !== undefined && !canMergeBody(preStatus);

      // ดาวน์โหลดรูปก่อนเปิด transaction เพื่อไม่ให้ค้างการเชื่อมต่อ DB ระหว่างรอเครือข่าย
      const images: { stored: StoredImage[]; failed: ImageFailure[] } = imagesLocked
        ? { stored: [], failed: [] }
        : await fetchAndStoreImages(input.image_urls, deps.storage, deps.env.IMAGE_MAX_BYTES);

      const outcome = await prisma.$transaction(async (tx) => {
        const match = await findMatchingStory(tx, { ...hashes, title: input.title });

        let storyId: number;
        let storyStatus: StoryStatus;
        let outcomeKind: "created" | "merged";
        let bodyMerged = false;

        if (match) {
          const story = await tx.story.findUniqueOrThrow({ where: { id: match.storyId } });
          const patch: { body?: string; relatedGameId?: number } = {};
          if (canMergeBody(story.status)) {
            const merged = mergeBody(story.body, input.body, input.source_name);
            if (merged !== story.body) {
              patch.body = merged;
              bodyMerged = true;
            }
          }
          // เติมลิงก์เกมเฉพาะตอนยังว่าง (ไม่เขียนทับที่แอดมินตั้งไว้)
          if (relatedGameId != null && story.relatedGameId == null && canMergeBody(story.status)) {
            patch.relatedGameId = relatedGameId;
          }
          if (Object.keys(patch).length > 0) {
            await tx.story.update({ where: { id: story.id }, data: patch });
          }
          storyId = story.id;
          storyStatus = story.status;
          outcomeKind = "merged";
        } else {
          const created = await tx.story.create({
            data: {
              title: input.title,
              body: input.body,
              summary: input.summary ?? null,
              categoryId: category.id,
              relatedGameId,
              tags: input.tags,
              language: input.language,
              contentHash: hashes.contentHash,
              status: "draft",
            },
          });
          storyId = created.id;
          storyStatus = created.status;
          outcomeKind = "created";
        }

        const rawItem = await tx.rawItem.create({
          data: {
            agentId: auth.agentId!,
            externalId: input.external_id,
            sourceName: input.source_name,
            sourceUrl: input.source_url,
            normalizedUrl,
            normalizedUrlHash: hashes.normalizedUrlHash,
            title: input.title,
            body: input.body,
            summary: input.summary ?? null,
            contentHash: hashes.contentHash,
            publishedAt,
            categoryId: category.id,
            tags: input.tags,
            language: input.language,
            imageUrls: input.image_urls,
            storyId,
          },
        });

        await tx.storySource.create({
          data: {
            storyId,
            rawItemId: rawItem.id,
            sourceName: input.source_name,
            sourceUrl: input.source_url,
            normalizedUrlHash: hashes.normalizedUrlHash,
          },
        });

        // ตรวจสถานะซ้ำใน transaction: ถ้า story ถูกอนุมัติระหว่างทาง จะไม่ผูกรูปเข้า story นั้น
        const attachImages = outcomeKind === "created" || canMergeBody(storyStatus);
        const imagesAttached = attachImages ? images.stored.length : 0;

        if (attachImages && images.stored.length > 0) {
          await tx.image.createMany({
            data: images.stored.map((img) => ({
              storyId,
              storageKey: img.storageKey,
              sourceUrl: img.sourceUrl,
              mime: img.mime,
              bytes: img.bytes,
              width: img.width,
              height: img.height,
            })),
          });
        }

        await writeAudit(tx, {
          actorKeyId: auth.keyId,
          action: outcomeKind === "created" ? "ingest.create_story" : "ingest.merge_into_story",
          entityType: "raw_item",
          entityId: rawItem.id,
          detail: {
            story_id: storyId,
            story_status: storyStatus,
            match_reason: match?.reason ?? null,
            images_stored: imagesAttached,
            images_locked: !attachImages,
            body_merged: bodyMerged,
          },
        });

        return {
          storyId,
          storyStatus,
          rawItemId: rawItem.id,
          outcomeKind,
          matchReason: match?.reason ?? null,
          imagesAttached,
          imagesLocked: !attachImages,
        };
      });

      return reply.code(201).send({
        raw_item_id: outcome.rawItemId,
        story_id: outcome.storyId,
        outcome: outcome.outcomeKind,
        match_reason: outcome.matchReason,
        story_status: outcome.storyStatus,
        images_stored: outcome.imagesAttached,
        images_locked: outcome.imagesLocked,
        images_failed: images.failed.map((f) => ({ source_url: f.sourceUrl, reason: f.reason })),
      });
    },
  );
}
