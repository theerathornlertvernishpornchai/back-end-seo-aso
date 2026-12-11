import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";
import type { FastifyInstance, FastifyReply } from "fastify";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import type { Env } from "../config.js";
import { actorOf, requireAdmin, requireRole } from "../auth.js";
import { prisma, writeAudit } from "../db.js";
import { conflict, forbidden, HttpError, notFound, unprocessable } from "../lib/errors.js";
import { listZip } from "../lib/deploy/archive.js";
import { ArchiveError } from "../lib/deploy/validate.js";
import {
  GAME_SLUG_RE,
  LocalGameStorage,
  planGameArchive,
  sha256OfFile,
  toAdminGameDto,
  toConsumerGameDto,
  toVersionDto,
} from "../lib/games.js";
import { receiveToFile } from "../lib/upload.js";
import { allowedCategoryIds } from "./consumer.js";

const idParam = z.object({ id: z.coerce.number().int().positive() });
const versionParams = z.object({
  id: z.coerce.number().int().positive(),
  version: z.coerce.number().int().positive(),
});
const slugParam = z.object({ slug: z.string().regex(GAME_SLUG_RE) });

const categoryCode = z.string().trim().min(1).max(64);
const tagsField = z.array(z.string().trim().min(1).max(64)).max(20);

const createBody = z.object({
  slug: z.string().trim().regex(GAME_SLUG_RE, "use lowercase letters, digits or - (max 64)"),
  title: z.string().trim().min(1).max(191),
  description: z.string().trim().max(5000).optional(),
  category_code: categoryCode,
  tags: tagsField.default([]),
});

const patchBody = z
  .object({
    title: z.string().trim().min(1).max(191).optional(),
    description: z.string().trim().max(5000).nullable().optional(),
    category_code: categoryCode.optional(),
    tags: tagsField.optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "nothing to update" });

const publishBody = z.object({ version: z.number().int().positive().optional() }).default({});

const uploadQuery = z.object({ notes: z.string().trim().max(500).optional() });

const consumerListQuery = z.object({
  category: z.string().trim().min(1).max(64).optional(),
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

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

const gameInclude = {
  category: { select: { code: true, name: true } },
  versions: true,
} satisfies Prisma.GameInclude;

function sendBundle(reply: FastifyReply, stream: Readable, opts: { sha256: string; bytes: number; filename: string }) {
  return reply
    .header("content-type", "application/zip")
    .header("content-length", String(opts.bytes))
    .header("content-disposition", `attachment; filename="${opts.filename}"`)
    .header("x-content-sha256", opts.sha256)
    .send(stream);
}

export function registerGameRoutes(app: FastifyInstance, deps: { env: Env; games: LocalGameStorage }) {
  const { env, games } = deps;
  const viewer = { preHandler: requireAdmin("viewer") };
  const editor = { preHandler: requireAdmin("editor") };
  const adminOnly = { preHandler: requireAdmin("admin") };
  const base = env.PUBLIC_BASE_URL;

  // ---------- แอดมิน ----------

  app.get("/v1/admin/games", viewer, async () => {
    const rows = await prisma.game.findMany({ include: gameInclude, orderBy: { updatedAt: "desc" }, take: 500 });
    return { items: rows.map((g) => toAdminGameDto(g, g.versions)) };
  });

  app.get<{ Params: { id: string } }>("/v1/admin/games/:id", viewer, async (request) => {
    const { id } = parse(idParam, request.params);
    const game = await prisma.game.findUnique({ where: { id }, include: gameInclude });
    if (!game) throw notFound("game");
    return toAdminGameDto(game, game.versions);
  });

  app.post("/v1/admin/games", editor, async (request, reply) => {
    const body = parse(createBody, request.body);
    const category = await prisma.category.findUnique({ where: { code: body.category_code } });
    if (!category) throw unprocessable(`unknown category '${body.category_code}'`);
    try {
      const game = await prisma.$transaction(async (tx) => {
        const g = await tx.game.create({
          data: {
            slug: body.slug,
            title: body.title,
            description: body.description ?? null,
            categoryId: category.id,
            tags: body.tags,
          },
          include: gameInclude,
        });
        await writeAudit(tx, {
          ...actorOf(request),
          action: "game.create",
          entityType: "game",
          entityId: g.id,
          detail: { slug: g.slug, title: g.title },
        });
        return g;
      });
      return reply.code(201).send(toAdminGameDto(game, game.versions));
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict("duplicate_slug", `game '${body.slug}' already exists`);
      throw err;
    }
  });

  app.patch<{ Params: { id: string } }>("/v1/admin/games/:id", editor, async (request) => {
    const { id } = parse(idParam, request.params);
    const body = parse(patchBody, request.body);
    const existing = await prisma.game.findUnique({ where: { id } });
    if (!existing) throw notFound("game");

    const data: Prisma.GameUpdateInput = {};
    if (body.title !== undefined) data.title = body.title;
    if (body.description !== undefined) data.description = body.description === "" ? null : body.description;
    if (body.tags !== undefined) data.tags = body.tags;
    if (body.category_code !== undefined) {
      const category = await prisma.category.findUnique({ where: { code: body.category_code } });
      if (!category) throw unprocessable(`unknown category '${body.category_code}'`);
      data.category = { connect: { id: category.id } };
    }

    const game = await prisma.$transaction(async (tx) => {
      const g = await tx.game.update({ where: { id }, data, include: gameInclude });
      await writeAudit(tx, {
        ...actorOf(request),
        action: "game.update",
        entityType: "game",
        entityId: id,
        detail: { fields: Object.keys(body) },
      });
      return g;
    });
    return toAdminGameDto(game, game.versions);
  });

  app.post<{ Params: { id: string } }>("/v1/admin/games/:id/publish", adminOnly, async (request) => {
    const { id } = parse(idParam, request.params);
    const body = parse(publishBody, request.body ?? {});
    const game = await prisma.game.findUnique({ where: { id }, include: { versions: true } });
    if (!game) throw notFound("game");
    if (game.versions.length === 0) throw conflict("no_version", "upload a game version before publishing");

    const target = body.version
      ? game.versions.find((v) => v.version === body.version)
      : [...game.versions].sort((a, b) => b.version - a.version)[0];
    if (!target) throw notFound("version");

    const updated = await prisma.$transaction(async (tx) => {
      const g = await tx.game.update({
        where: { id },
        data: {
          status: "published",
          activeVersionId: target.id,
          publishedAt: game.status === "published" ? game.publishedAt : new Date(),
        },
        include: gameInclude,
      });
      await writeAudit(tx, {
        ...actorOf(request),
        action: "game.publish",
        entityType: "game",
        entityId: id,
        detail: { version: target.version },
      });
      return g;
    });
    return toAdminGameDto(updated, updated.versions);
  });

  app.post<{ Params: { id: string } }>("/v1/admin/games/:id/unpublish", adminOnly, async (request) => {
    const { id } = parse(idParam, request.params);
    const game = await prisma.game.findUnique({ where: { id } });
    if (!game) throw notFound("game");
    const updated = await prisma.$transaction(async (tx) => {
      const g = await tx.game.update({
        where: { id },
        data: { status: "draft", publishedAt: null },
        include: gameInclude,
      });
      await writeAudit(tx, { ...actorOf(request), action: "game.unpublish", entityType: "game", entityId: id });
      return g;
    });
    return toAdminGameDto(updated, updated.versions);
  });

  app.delete<{ Params: { id: string } }>("/v1/admin/games/:id", adminOnly, async (request, reply) => {
    const { id } = parse(idParam, request.params);
    const game = await prisma.game.findUnique({ where: { id }, include: { versions: true } });
    if (!game) throw notFound("game");
    if (game.status === "published") throw conflict("game_published", "unpublish the game before deleting it");

    await prisma.$transaction(async (tx) => {
      await tx.game.delete({ where: { id } });
      await writeAudit(tx, {
        ...actorOf(request),
        action: "game.delete",
        entityType: "game",
        entityId: id,
        detail: { slug: game.slug, versions: game.versions.length },
      });
    });

    // ลบไฟล์ zip ที่ไม่มีเวอร์ชันไหนใช้แล้ว (เนื้อเดียวกันอาจถูกใช้ร่วมกับเกมอื่น)
    for (const sha of new Set(game.versions.map((v) => v.sha256))) {
      const stillUsed = await prisma.gameVersion.count({ where: { sha256: sha } });
      if (stillUsed === 0) await games.remove(sha).catch(() => undefined);
    }
    return reply.code(204).send();
  });

  app.get<{ Params: { id: string; version: string } }>(
    "/v1/admin/games/:id/versions/:version/bundle",
    viewer,
    async (request, reply) => {
      const { id, version } = parse(versionParams, request.params);
      const row = await prisma.gameVersion.findUnique({
        where: { gameId_version: { gameId: id, version } },
        include: { game: { select: { slug: true } } },
      });
      if (!row || !(await games.exists(row.sha256))) throw notFound("version");
      return sendBundle(reply, games.openRead(row.sha256), {
        sha256: row.sha256,
        bytes: await games.size(row.sha256),
        filename: `${row.game.slug}-v${row.version}.zip`,
      });
    },
  );

  // อัปโหลด zip เป็น body ตรงๆ (แยก scope เพื่อให้ content-type parser แบบ stream ใช้เฉพาะ route นี้)
  void app.register(async (scope) => {
    scope.addContentTypeParser(
      ["application/zip", "application/x-zip-compressed", "application/octet-stream"],
      (_req, payload, done) => done(null, payload),
    );

    scope.post<{ Params: { id: string } }>(
      "/v1/admin/games/:id/versions",
      { ...editor, bodyLimit: env.GAME_MAX_BYTES + 1024 * 1024 },
      async (request, reply) => {
        const { id } = parse(idParam, request.params);
        const { notes } = parse(uploadQuery, request.query);
        const game = await prisma.game.findUnique({ where: { id } });
        if (!game) throw notFound("game");

        const declared = Number(request.headers["content-length"] ?? 0);
        if (declared > env.GAME_MAX_BYTES) {
          throw new HttpError(413, "payload_too_large", `upload is larger than ${env.GAME_MAX_BYTES} bytes`);
        }

        const dir = await mkdtemp(join(env.DEPLOY_TMP_DIR ?? tmpdir(), "game-"));
        try {
          const zipPath = join(dir, "upload.zip");
          const bytes = await receiveToFile(request.body as Readable, zipPath, env.GAME_MAX_BYTES);

          let plan;
          try {
            const entries = await listZip(zipPath, env.GAME_MAX_FILES);
            plan = planGameArchive(entries, {
              maxFiles: env.GAME_MAX_FILES,
              maxUnpackedBytes: env.GAME_MAX_UNPACKED_BYTES,
            });
          } catch (err) {
            if (err instanceof ArchiveError) throw unprocessable(err.message, { code: err.code });
            throw err;
          }

          const sha256 = await sha256OfFile(zipPath);
          await games.putFile(sha256, zipPath);

          try {
            const version = await prisma.$transaction(async (tx) => {
              const last = await tx.gameVersion.aggregate({ where: { gameId: id }, _max: { version: true } });
              const v = await tx.gameVersion.create({
                data: {
                  gameId: id,
                  version: (last._max.version ?? 0) + 1,
                  sha256,
                  bytes,
                  fileCount: plan.fileCount,
                  unpackedBytes: Math.min(plan.unpackedBytes, 2_147_483_647),
                  rootPrefix: plan.rootPrefix,
                  notes: notes ?? null,
                  createdByAdminId: actorOf(request).actorAdminId,
                  createdByKeyId: actorOf(request).actorKeyId,
                },
              });
              await writeAudit(tx, {
                ...actorOf(request),
                action: "game.version_upload",
                entityType: "game",
                entityId: id,
                detail: { version: v.version, sha256, bytes },
              });
              return v;
            });
            return reply.code(201).send(toVersionDto(version));
          } catch (err) {
            if (isUniqueViolation(err)) throw conflict("version_conflict", "another upload won the race; try again");
            throw err;
          }
        } finally {
          await rm(dir, { recursive: true, force: true }).catch(() => undefined);
        }
      },
    );
  });

  // ---------- consumer ----------

  app.get("/v1/games", { preHandler: requireRole("consumer") }, async (request, reply) => {
    const auth = request.auth!;
    const q = parse(consumerListQuery, request.query);

    const allowed = await allowedCategoryIds(auth.consumerId!);
    let categoryIds = allowed.map((c) => c.id);
    if (q.category) {
      const match = allowed.find((c) => c.code === q.category);
      if (!match) throw forbidden("this consumer cannot read the requested category");
      categoryIds = [match.id];
    }

    const rows =
      categoryIds.length === 0
        ? []
        : await prisma.game.findMany({
            where: { status: "published", activeVersionId: { not: null }, categoryId: { in: categoryIds } },
            include: { category: { select: { code: true, name: true } } },
            orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
            take: q.limit,
          });
    const versions = await prisma.gameVersion.findMany({
      where: { id: { in: rows.map((g) => g.activeVersionId!).filter(Boolean) } },
    });
    const byId = new Map(versions.map((v) => [v.id, v]));
    const items = rows.flatMap((g) => {
      const active = byId.get(g.activeVersionId!);
      return active ? [toConsumerGameDto(g, active, base)] : [];
    });

    const body = { items };
    const etag = `"${createHash("sha256").update(JSON.stringify(body)).digest("hex").slice(0, 32)}"`;
    reply.header("etag", etag).header("cache-control", "private, no-cache");
    if (request.headers["if-none-match"] === etag) return reply.code(304).send();
    return body;
  });

  async function loadPublishedForConsumer(slug: string, consumerId: number) {
    const allowed = await allowedCategoryIds(consumerId);
    const game = await prisma.game.findFirst({
      where: {
        slug,
        status: "published",
        activeVersionId: { not: null },
        categoryId: { in: allowed.map((c) => c.id) },
      },
      include: { category: { select: { code: true, name: true } } },
    });
    // ไม่บอกว่ามีอยู่หรือไม่ ถ้าเข้าถึงไม่ได้ — ตอบ 404 เสมอ
    if (!game) throw notFound("game");
    const active = await prisma.gameVersion.findUnique({ where: { id: game.activeVersionId! } });
    if (!active) throw notFound("game");
    return { game, active };
  }

  app.get<{ Params: { slug: string } }>("/v1/games/:slug", { preHandler: requireRole("consumer") }, async (request, reply) => {
    const parsed = slugParam.safeParse(request.params);
    if (!parsed.success) throw notFound("game");
    const { game, active } = await loadPublishedForConsumer(parsed.data.slug, request.auth!.consumerId!);
    const body = toConsumerGameDto(game, active, base);
    const etag = `"${createHash("sha256").update(JSON.stringify(body)).digest("hex").slice(0, 32)}"`;
    reply.header("etag", etag).header("cache-control", "private, no-cache");
    if (request.headers["if-none-match"] === etag) return reply.code(304).send();
    return body;
  });

  app.get<{ Params: { slug: string } }>(
    "/v1/games/:slug/bundle",
    { preHandler: requireRole("consumer") },
    async (request, reply) => {
      const parsed = slugParam.safeParse(request.params);
      if (!parsed.success) throw notFound("game");
      const { game, active } = await loadPublishedForConsumer(parsed.data.slug, request.auth!.consumerId!);

      const etag = `"${active.sha256}"`;
      reply.header("etag", etag).header("cache-control", "private, no-cache");
      if (request.headers["if-none-match"] === etag) return reply.code(304).send();
      if (!(await games.exists(active.sha256))) throw new HttpError(500, "internal_error", "game file is missing");
      return sendBundle(reply, games.openRead(active.sha256), {
        sha256: active.sha256,
        bytes: await games.size(active.sha256),
        filename: `${game.slug}-v${active.version}.zip`,
      });
    },
  );
}
