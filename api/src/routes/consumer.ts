import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireRole, authenticate } from "../auth.js";
import { badRequest, forbidden, notFound } from "../lib/errors.js";
import { GAME_SLUG_RE } from "../lib/games.js";
import { storyInclude, toStoryDto } from "../lib/stories.js";
import type { ImageStorage } from "../lib/images.js";
import type { Env } from "../config.js";

const feedQuery = z.object({
  category: z.string().trim().min(1).max(64).optional(),
  since: z.iso.datetime({ offset: true }).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const gameNewsQuery = feedQuery.extend({
  /** กรองเฉพาะข่าวที่ผูกกับเกม slug นี้ */
  game: z
    .string()
    .trim()
    .regex(GAME_SLUG_RE, "invalid game slug")
    .optional(),
});

function encodeCursor(publishedAt: Date, id: number): string {
  return Buffer.from(`${publishedAt.getTime()}:${id}`).toString("base64url");
}

function decodeCursor(cursor: string): { publishedAt: Date; id: number } {
  const raw = Buffer.from(cursor, "base64url").toString("utf8");
  const m = /^(\d+):(\d+)$/.exec(raw);
  if (!m) throw badRequest("invalid cursor");
  return { publishedAt: new Date(Number(m[1])), id: Number(m[2]) };
}

function etagOf(payload: unknown): string {
  return `"${createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 32)}"`;
}

/** หมวดที่ consumer อ่านได้ */
export async function allowedCategoryIds(consumerId: number): Promise<{ id: number; code: string }[]> {
  const rows = await prisma.consumerCategory.findMany({
    where: { consumerId },
    include: { category: { select: { id: true, code: true } } },
  });
  return rows.map((r) => r.category);
}

export function registerConsumerRoutes(
  app: FastifyInstance,
  deps: { env: Env; storage: ImageStorage },
) {
  app.get("/v1/feed", { preHandler: requireRole("consumer") }, async (request, reply) => {
    const auth = request.auth!;
    const parsed = feedQuery.safeParse(request.query);
    if (!parsed.success) throw badRequest("invalid query", parsed.error.issues);
    const q = parsed.data;

    const allowed = await allowedCategoryIds(auth.consumerId!);
    let categoryIds = allowed.map((c) => c.id);
    if (q.category) {
      const match = allowed.find((c) => c.code === q.category);
      if (!match) throw forbidden("this consumer cannot read the requested category");
      categoryIds = [match.id];
    }

    const cursor = q.cursor ? decodeCursor(q.cursor) : null;
    const where = {
      status: "published" as const,
      categoryId: { in: categoryIds },
      ...(q.since ? { publishedAt: { gte: new Date(q.since) } } : {}),
      ...(cursor
        ? {
            OR: [
              { publishedAt: { lt: cursor.publishedAt } },
              { publishedAt: cursor.publishedAt, id: { lt: cursor.id } },
            ],
          }
        : {}),
    };

    const rows =
      categoryIds.length === 0
        ? []
        : await prisma.story.findMany({
            where,
            include: storyInclude,
            orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
            take: q.limit + 1,
          });

    const hasMore = rows.length > q.limit;
    const page = rows.slice(0, q.limit);
    const last = page[page.length - 1];
    const body = {
      items: page.map((s) => toStoryDto(s, deps.env.PUBLIC_BASE_URL)),
      next_cursor: hasMore && last?.publishedAt ? encodeCursor(last.publishedAt, last.id) : null,
    };

    const etag = etagOf(body);
    reply.header("etag", etag).header("cache-control", "private, no-cache");
    if (request.headers["if-none-match"] === etag) return reply.code(304).send();
    return body;
  });

  app.get<{ Params: { id: string } }>(
    "/v1/stories/:id",
    { preHandler: requireRole("consumer") },
    async (request, reply) => {
      const auth = request.auth!;
      const id = Number(request.params.id);
      if (!Number.isInteger(id) || id <= 0) throw notFound("story");

      const allowed = await allowedCategoryIds(auth.consumerId!);
      const story = await prisma.story.findFirst({
        where: {
          id,
          status: "published",
          categoryId: { in: allowed.map((c) => c.id) },
        },
        include: storyInclude,
      });
      // ไม่บอกว่ามีอยู่หรือไม่ ถ้าเข้าถึงไม่ได้ — ตอบ 404 เสมอ
      if (!story) throw notFound("story");

      const body = toStoryDto(story, deps.env.PUBLIC_BASE_URL);
      const etag = etagOf(body);
      reply.header("etag", etag).header("cache-control", "private, no-cache");
      if (request.headers["if-none-match"] === etag) return reply.code(304).send();
      return body;
    },
  );

  /**
   * ข่าวที่ผูกกับเกม (related_game) — สำหรับเว็บเกมดึงหัวข้อ/รูป/เนื้อหา SEO
   * เห็นเฉพาะข่าว published ที่ลิงก์เกม published และหมวดของทั้งข่าว+เกมอยู่ในสิทธิ์ consumer
   */
  app.get("/v1/game-news", { preHandler: requireRole("consumer") }, async (request, reply) => {
    const auth = request.auth!;
    const parsed = gameNewsQuery.safeParse(request.query);
    if (!parsed.success) throw badRequest("invalid query", parsed.error.issues);
    const q = parsed.data;

    const allowed = await allowedCategoryIds(auth.consumerId!);
    let categoryIds = allowed.map((c) => c.id);
    if (q.category) {
      const match = allowed.find((c) => c.code === q.category);
      if (!match) throw forbidden("this consumer cannot read the requested category");
      categoryIds = [match.id];
    }

    if (categoryIds.length === 0) {
      const empty = { items: [], next_cursor: null as string | null };
      const etag = etagOf(empty);
      reply.header("etag", etag).header("cache-control", "private, no-cache");
      if (request.headers["if-none-match"] === etag) return reply.code(304).send();
      return empty;
    }

    const cursor = q.cursor ? decodeCursor(q.cursor) : null;
    const where = {
      status: "published" as const,
      relatedGameId: { not: null },
      categoryId: { in: categoryIds },
      relatedGame: {
        status: "published" as const,
        categoryId: { in: allowed.map((c) => c.id) },
        ...(q.game ? { slug: q.game } : {}),
      },
      ...(q.since ? { publishedAt: { gte: new Date(q.since) } } : {}),
      ...(cursor
        ? {
            OR: [
              { publishedAt: { lt: cursor.publishedAt } },
              { publishedAt: cursor.publishedAt, id: { lt: cursor.id } },
            ],
          }
        : {}),
    };

    const rows = await prisma.story.findMany({
      where,
      include: storyInclude,
      orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
      take: q.limit + 1,
    });

    const hasMore = rows.length > q.limit;
    const page = rows.slice(0, q.limit);
    const last = page[page.length - 1];
    const body = {
      items: page.map((s) => toStoryDto(s, deps.env.PUBLIC_BASE_URL)),
      next_cursor: hasMore && last?.publishedAt ? encodeCursor(last.publishedAt, last.id) : null,
    };

    const etag = etagOf(body);
    reply.header("etag", etag).header("cache-control", "private, no-cache");
    if (request.headers["if-none-match"] === etag) return reply.code(304).send();
    return body;
  });

  // รูปที่เก็บไว้: เปิดได้เมื่อ story ของรูปนั้นเผยแพร่แล้ว หรือเป็นคำขอจาก admin (เพื่อดูตัวอย่างก่อนเผยแพร่)
  app.get<{ Params: { key: string } }>("/storage/images/:key", async (request, reply) => {
    const key = request.params.key;
    if (!/^[a-f0-9]{64}\.webp$/.test(key)) throw notFound("image");

    const images = await prisma.image.findMany({
      where: { storageKey: key },
      include: { story: { select: { status: true } } },
    });
    if (images.length === 0) throw notFound("image");

    let allowed = images.some((i) => i.story.status === "published");
    if (!allowed) {
      // ยอม API key หรือ session ของแอดมิน (cookie); ไม่มีทั้งคู่ก็ตอบ 404 เหมือนเดิม
      try {
        const auth = await authenticate(request as FastifyRequest);
        allowed = auth.role === "admin";
      } catch {
        allowed = false;
      }
    }
    if (!allowed) throw notFound("image");
    if (!(await deps.storage.exists(key))) throw notFound("image");

    reply
      .header("content-type", "image/webp")
      .header("cache-control", allowed ? "public, max-age=86400, immutable" : "private, no-store");
    return reply.send(deps.storage.openRead(key));
  });
}
