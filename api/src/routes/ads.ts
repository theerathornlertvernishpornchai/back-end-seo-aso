import type { FastifyInstance } from "fastify";
import { Prisma } from "@prisma/client";
import sharp from "sharp";
import { z } from "zod";
import type { Env } from "../config.js";
import { actorOf, requireAdmin, requireRole } from "../auth.js";
import { prisma, writeAudit } from "../db.js";
import { forbidden, notFound, unprocessable } from "../lib/errors.js";
import type { ImageStorage } from "../lib/images.js";
import { sha256Hex } from "../lib/text.js";
import { allowedCategoryIds } from "./consumer.js";

const idParam = z.object({ id: z.coerce.number().int().positive() });
const keySlug = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9_-]*$/i, "use letters, digits, - or _");

const httpUrl = z
  .string()
  .trim()
  .url()
  .refine((u) => u.startsWith("http://") || u.startsWith("https://"), "must be http(s) URL");

const storageKeySchema = z
  .string()
  .trim()
  .regex(/^[a-f0-9]{64}\.webp$/, "invalid storage_key");

const createLinkBody = z.object({
  key: keySlug,
  label: z.string().trim().min(1).max(191),
  url: httpUrl,
  category_code: z.string().trim().min(1).max(64).nullable().optional(),
  active: z.boolean().default(true),
  sort_order: z.coerce.number().int().min(-9999).max(9999).default(0),
});

const patchLinkBody = z
  .object({
    key: keySlug.optional(),
    label: z.string().trim().min(1).max(191).optional(),
    url: httpUrl.optional(),
    category_code: z.string().trim().min(1).max(64).nullable().optional(),
    active: z.boolean().optional(),
    sort_order: z.coerce.number().int().min(-9999).max(9999).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "nothing to update" });

const createBannerBody = z.object({
  title: z.string().trim().min(1).max(191),
  slot: z.string().trim().min(1).max(64),
  storage_key: storageKeySchema,
  mime: z.string().trim().min(1).max(64).default("image/webp"),
  bytes: z.coerce.number().int().positive(),
  width: z.coerce.number().int().positive(),
  height: z.coerce.number().int().positive(),
  target_url: httpUrl,
  category_code: z.string().trim().min(1).max(64).nullable().optional(),
  active: z.boolean().default(true),
  sort_order: z.coerce.number().int().min(-9999).max(9999).default(0),
});

const patchBannerBody = z
  .object({
    title: z.string().trim().min(1).max(191).optional(),
    slot: z.string().trim().min(1).max(64).optional(),
    storage_key: storageKeySchema.optional(),
    mime: z.string().trim().min(1).max(64).optional(),
    bytes: z.coerce.number().int().positive().optional(),
    width: z.coerce.number().int().positive().optional(),
    height: z.coerce.number().int().positive().optional(),
    target_url: httpUrl.optional(),
    category_code: z.string().trim().min(1).max(64).nullable().optional(),
    active: z.boolean().optional(),
    sort_order: z.coerce.number().int().min(-9999).max(9999).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "nothing to update" });

const consumerAdsQuery = z.object({
  category: z.string().trim().min(1).max(64).optional(),
  slot: z.string().trim().min(1).max(64).optional(),
  type: z.enum(["all", "links", "banners"]).default("all"),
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

const catSelect = { category: { select: { code: true, name: true } } } as const;

type LinkRow = Prisma.PromoLinkGetPayload<{ include: typeof catSelect }>;
type BannerRow = Prisma.AdBannerGetPayload<{ include: typeof catSelect }>;

function toLinkDto(r: LinkRow) {
  return {
    id: r.id,
    key: r.key,
    label: r.label,
    url: r.url,
    category: r.category?.code ?? null,
    category_name: r.category?.name ?? null,
    active: r.active,
    sort_order: r.sortOrder,
    created_at: r.createdAt.toISOString(),
    updated_at: r.updatedAt.toISOString(),
  };
}

function toBannerDto(r: BannerRow, base: string) {
  return {
    id: r.id,
    title: r.title,
    alt: r.title,
    slot: r.slot,
    storage_key: r.storageKey,
    image_url: `${base}/storage/banners/${r.storageKey}`,
    target_url: r.targetUrl,
    mime: r.mime,
    bytes: r.bytes,
    width: r.width,
    height: r.height,
    category: r.category?.code ?? null,
    category_name: r.category?.name ?? null,
    active: r.active,
    sort_order: r.sortOrder,
    created_at: r.createdAt.toISOString(),
    updated_at: r.updatedAt.toISOString(),
  };
}

async function resolveCategoryId(code: string | null | undefined): Promise<number | null | undefined> {
  if (code === undefined) return undefined;
  if (code === null || code === "") return null;
  const cat = await prisma.category.findUnique({ where: { code } });
  if (!cat) throw unprocessable(`unknown category '${code}'`);
  return cat.id;
}

export function registerAdsRoutes(app: FastifyInstance, deps: { env: Env; storage: ImageStorage }) {
  const { env, storage } = deps;
  const base = env.PUBLIC_BASE_URL.replace(/\/$/, "");
  const viewer = { preHandler: requireAdmin("viewer") };
  const editor = { preHandler: requireAdmin("editor") };
  const adminOnly = { preHandler: requireAdmin("admin") };

  // ---------- Consumer API (เส้นเดียวรวมทั้ง URL และ Banners) ----------

  app.get("/v1/ads", { preHandler: requireRole("consumer") }, async (request) => {
    const q = parse(consumerAdsQuery, request.query);
    const allowedCats = await allowedCategoryIds(request.auth!.consumerId!);
    const allowedIds = allowedCats.map((c) => c.id);

    let scopedIds: number[] | null = null;
    if (q.category) {
      const match = allowedCats.find((c) => c.code === q.category);
      if (!match) {
        throw forbidden(`consumer does not have access to category '${q.category}'`);
      }
      scopedIds = [match.id];
    } else if (allowedIds.length > 0) {
      scopedIds = allowedIds;
    }

    const scopeWhere = scopedIds
      ? { OR: [{ categoryId: { in: scopedIds } }, { categoryId: null }] }
      : { categoryId: null };

    const [links, banners]: [LinkRow[], BannerRow[]] = await Promise.all([
      q.type === "banners"
        ? Promise.resolve<LinkRow[]>([])
        : prisma.promoLink.findMany({
            where: { active: true, ...scopeWhere },
            include: catSelect,
            orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
          }),
      q.type === "links"
        ? Promise.resolve<BannerRow[]>([])
        : prisma.adBanner.findMany({
            where: {
              active: true,
              ...(q.slot ? { slot: q.slot } : {}),
              ...scopeWhere,
            },
            include: catSelect,
            orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
          }),
    ]);

    return {
      links: links.map(toLinkDto),
      banners: banners.map((b) => toBannerDto(b, base)),
    };
  });

  // ---------- เสิร์ฟรูปแบนเนอร์ ----------

  // A neutral media path lets admin previews load when browser filters block banner URLs.
  for (const imagePath of ["/storage/banners/:key", "/storage/media/:key"]) {
    app.get<{ Params: { key: string } }>(imagePath, async (request, reply) => {
    const { key } = request.params;
    if (!/^[a-f0-9]{64}\.webp$/.test(key)) throw notFound("banner image");
    if (!(await storage.exists(key))) throw notFound("banner image");
    reply.header("content-type", "image/webp");
    reply.header("cache-control", "public, max-age=86400");
    return reply.send(storage.openRead(key));
    });
  }

  // ---------- Admin: Promo Links ----------

  app.get("/v1/admin/ads/links", viewer, async () => {
    const rows = await prisma.promoLink.findMany({
      include: catSelect,
      orderBy: [{ sortOrder: "asc" }, { id: "desc" }],
      take: 500,
    });
    return { items: rows.map(toLinkDto) };
  });

  app.post("/v1/admin/ads/links", editor, async (request, reply) => {
    const body = parse(createLinkBody, request.body);
    const categoryId = await resolveCategoryId(body.category_code);
    const row = await prisma.$transaction(async (tx) => {
      const created = await tx.promoLink.create({
        data: {
          key: body.key,
          label: body.label,
          url: body.url,
          categoryId: categoryId ?? null,
          active: body.active,
          sortOrder: body.sort_order,
        },
        include: catSelect,
      });
      await writeAudit(tx, { ...actorOf(request), action: "promo_link.create", entityType: "promo_link", entityId: created.id });
      return created;
    });
    return reply.code(201).send(toLinkDto(row));
  });

  app.patch<{ Params: { id: string } }>("/v1/admin/ads/links/:id", editor, async (request) => {
    const { id } = parse(idParam, request.params);
    const body = parse(patchLinkBody, request.body);
    const existing = await prisma.promoLink.findUnique({ where: { id } });
    if (!existing) throw notFound("promo link");
    const categoryId = await resolveCategoryId(body.category_code);
    const row = await prisma.$transaction(async (tx) => {
      const updated = await tx.promoLink.update({
        where: { id },
        data: {
          ...(body.key !== undefined ? { key: body.key } : {}),
          ...(body.label !== undefined ? { label: body.label } : {}),
          ...(body.url !== undefined ? { url: body.url } : {}),
          ...(categoryId !== undefined ? { categoryId } : {}),
          ...(body.active !== undefined ? { active: body.active } : {}),
          ...(body.sort_order !== undefined ? { sortOrder: body.sort_order } : {}),
        },
        include: catSelect,
      });
      await writeAudit(tx, { ...actorOf(request), action: "promo_link.update", entityType: "promo_link", entityId: id });
      return updated;
    });
    return toLinkDto(row);
  });

  app.delete<{ Params: { id: string } }>("/v1/admin/ads/links/:id", adminOnly, async (request) => {
    const { id } = parse(idParam, request.params);
    const existing = await prisma.promoLink.findUnique({ where: { id } });
    if (!existing) throw notFound("promo link");
    await prisma.$transaction(async (tx) => {
      await tx.promoLink.delete({ where: { id } });
      await writeAudit(tx, { ...actorOf(request), action: "promo_link.delete", entityType: "promo_link", entityId: id });
    });
    return { deleted: true, id };
  });

  // ---------- Admin: Ad Banners ----------

  // รับไฟล์รูปแบนเนอร์แบบ raw binary (รองรับ png/jpeg/webp/gif) แปลงเป็น webp แล้วเก็บใน storage
  app.register(async (sub) => {
    sub.addContentTypeParser(
      ["image/png", "image/jpeg", "image/webp", "image/gif", "application/octet-stream"],
      { parseAs: "buffer", bodyLimit: env.IMAGE_MAX_BYTES },
      (_req, body, done) => done(null, body),
    );

    sub.post("/v1/admin/ads/banners/upload", editor, async (request, reply) => {
      const buf = request.body;
      if (!Buffer.isBuffer(buf) || buf.length === 0) {
        throw unprocessable("empty image body");
      }
      let out: Buffer;
      let width = 0;
      let height = 0;
      try {
        const img = sharp(buf, { animated: false });
        const meta = await img.metadata();
        if (!meta.width || !meta.height) throw new Error("missing dimensions");
        out = await img.webp({ quality: 88 }).toBuffer();
        const outMeta = await sharp(out).metadata();
        width = outMeta.width ?? meta.width;
        height = outMeta.height ?? meta.height;
      } catch {
        throw unprocessable("invalid or unsupported image file");
      }
      const storageKey = `${sha256Hex(out)}.webp`;
      if (!(await storage.exists(storageKey))) {
        await storage.put(storageKey, out);
      }
      return reply.code(201).send({
        storage_key: storageKey,
        mime: "image/webp",
        bytes: out.length,
        width,
        height,
        image_url: `${base}/storage/banners/${storageKey}`,
      });
    });
  });

  app.get("/v1/admin/ads/banners", viewer, async () => {
    const rows = await prisma.adBanner.findMany({
      include: catSelect,
      orderBy: [{ sortOrder: "asc" }, { id: "desc" }],
      take: 500,
    });
    return { items: rows.map((b) => toBannerDto(b, base)) };
  });

  app.post("/v1/admin/ads/banners", editor, async (request, reply) => {
    const body = parse(createBannerBody, request.body);
    if (!(await storage.exists(body.storage_key))) {
      throw unprocessable("uploaded banner image not found");
    }
    const categoryId = await resolveCategoryId(body.category_code);
    const row = await prisma.$transaction(async (tx) => {
      const created = await tx.adBanner.create({
        data: {
          title: body.title,
          slot: body.slot,
          storageKey: body.storage_key,
          mime: body.mime,
          bytes: body.bytes,
          width: body.width,
          height: body.height,
          targetUrl: body.target_url,
          categoryId: categoryId ?? null,
          active: body.active,
          sortOrder: body.sort_order,
        },
        include: catSelect,
      });
      await writeAudit(tx, { ...actorOf(request), action: "ad_banner.create", entityType: "ad_banner", entityId: created.id });
      return created;
    });
    return reply.code(201).send(toBannerDto(row, base));
  });

  app.patch<{ Params: { id: string } }>("/v1/admin/ads/banners/:id", editor, async (request) => {
    const { id } = parse(idParam, request.params);
    const body = parse(patchBannerBody, request.body);
    const existing = await prisma.adBanner.findUnique({ where: { id } });
    if (!existing) throw notFound("ad banner");
    if (body.storage_key && !(await storage.exists(body.storage_key))) {
      throw unprocessable("uploaded banner image not found");
    }
    const categoryId = await resolveCategoryId(body.category_code);
    const row = await prisma.$transaction(async (tx) => {
      const updated = await tx.adBanner.update({
        where: { id },
        data: {
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.slot !== undefined ? { slot: body.slot } : {}),
          ...(body.storage_key !== undefined ? { storageKey: body.storage_key } : {}),
          ...(body.mime !== undefined ? { mime: body.mime } : {}),
          ...(body.bytes !== undefined ? { bytes: body.bytes } : {}),
          ...(body.width !== undefined ? { width: body.width } : {}),
          ...(body.height !== undefined ? { height: body.height } : {}),
          ...(body.target_url !== undefined ? { targetUrl: body.target_url } : {}),
          ...(categoryId !== undefined ? { categoryId } : {}),
          ...(body.active !== undefined ? { active: body.active } : {}),
          ...(body.sort_order !== undefined ? { sortOrder: body.sort_order } : {}),
        },
        include: catSelect,
      });
      await writeAudit(tx, { ...actorOf(request), action: "ad_banner.update", entityType: "ad_banner", entityId: id });
      return updated;
    });
    return toBannerDto(row, base);
  });

  app.delete<{ Params: { id: string } }>("/v1/admin/ads/banners/:id", adminOnly, async (request) => {
    const { id } = parse(idParam, request.params);
    const existing = await prisma.adBanner.findUnique({ where: { id } });
    if (!existing) throw notFound("ad banner");
    await prisma.$transaction(async (tx) => {
      await tx.adBanner.delete({ where: { id } });
      await writeAudit(tx, { ...actorOf(request), action: "ad_banner.delete", entityType: "ad_banner", entityId: id });
    });
    return { deleted: true, id };
  });
}
