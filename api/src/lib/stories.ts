import type { Prisma, Story, StoryStatus } from "@prisma/client";
import { prisma, type Tx } from "../db.js";
import { conflict } from "./errors.js";
import { titleSimilarity } from "./text.js";

/** ค่าที่ใช้ตัดสินว่าข่าวใหม่คือเรื่องเดียวกับ story ที่มีอยู่ */
export const TITLE_SIMILARITY_THRESHOLD = 0.75;
export const DUPLICATE_LOOKBACK_DAYS = 7;

/** ทางเดินสถานะ: draft → approved → published (คืนจาก published → approved ได้), และ rejected จาก draft/approved */
const TRANSITIONS: Record<string, StoryStatus[]> = {
  approve: ["draft"],
  reject: ["draft", "approved"],
  publish: ["approved"],
  unpublish: ["published"],
};

export function assertTransition(current: StoryStatus, action: keyof typeof TRANSITIONS): void {
  if (!TRANSITIONS[action]!.includes(current)) {
    throw conflict("invalid_transition", `cannot ${action} a story in status '${current}'`, {
      current,
      action,
    });
  }
}

export function assertEditable(current: StoryStatus): void {
  if (current !== "draft") {
    throw conflict("not_editable", `story in status '${current}' cannot be edited`, { current });
  }
}

/**
 * การรวมข่าวจาก ingest จะแก้เนื้อหาของ story ได้เฉพาะตอนเป็น draft
 * story ที่อนุมัติ/เผยแพร่แล้วยังรับข่าวดิบและแหล่งเพิ่มได้ แต่ไม่ถูกแก้ body (ดู SPEC ข้อ 7)
 */
export function canMergeBody(status: StoryStatus): boolean {
  return status === "draft";
}

export type MetadataField = "summary" | "tags";

export interface MetadataFillPlan {
  /** ค่าที่จะเขียนลง story (มีเฉพาะช่องที่ว่างอยู่จริง) */
  data: { summary?: string; tags?: string[] };
  updated: MetadataField[];
  skipped: { field: MetadataField; reason: "already_set" }[];
}

/**
 * วางแผนเติมสรุป/แท็กให้ story: เติมเฉพาะช่องที่ยังว่าง ไม่เขียนทับค่าที่มีอยู่แล้ว
 * (กันบอทเขียนทับสิ่งที่คนในแอดมินแก้ไว้) แท็กที่ซ้ำกันเองถูกตัดออก
 */
export function planMetadataFill(
  current: { summary: string | null; tags: unknown },
  input: { summary?: string; tags?: string[] },
): MetadataFillPlan {
  const plan: MetadataFillPlan = { data: {}, updated: [], skipped: [] };

  if (input.summary !== undefined) {
    if ((current.summary ?? "").trim() === "") {
      plan.data.summary = input.summary;
      plan.updated.push("summary");
    } else {
      plan.skipped.push({ field: "summary", reason: "already_set" });
    }
  }

  if (input.tags !== undefined) {
    const existing = Array.isArray(current.tags) ? current.tags.filter((t) => typeof t === "string" && t.trim() !== "") : [];
    if (existing.length === 0) {
      const seen = new Set<string>();
      const tags: string[] = [];
      for (const tag of input.tags) {
        const key = tag.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        tags.push(tag);
      }
      plan.data.tags = tags;
      plan.updated.push("tags");
    } else {
      plan.skipped.push({ field: "tags", reason: "already_set" });
    }
  }

  return plan;
}

/** ต่อท้ายเนื้อหาจากแหล่งใหม่ โดยไม่ซ้ำกับที่มีอยู่ (ตรวจจากข้อความบางส่วนของต้นฉบับ) */
export function mergeBody(existing: string, incoming: string, sourceName: string): string {
  const probe = incoming.trim().slice(0, 200);
  if (probe.length === 0 || existing.includes(probe)) return existing;
  return `${existing.trimEnd()}\n\n---\nเพิ่มเติมจาก ${sourceName}:\n${incoming.trim()}`;
}

export interface FindMatchInput {
  normalizedUrlHash: string;
  contentHash: string;
  title: string;
}

export interface MatchResult {
  storyId: number;
  reason: "same_url" | "same_content" | "similar_title";
}

/** หา story เดิมที่ข่าวนี้ควรรวมเข้าไป (ไม่รวม story ที่ถูกปฏิเสธ) */
export async function findMatchingStory(db: Tx | typeof prisma, input: FindMatchInput): Promise<MatchResult | null> {
  const byUrl = await db.rawItem.findFirst({
    where: { normalizedUrlHash: input.normalizedUrlHash, storyId: { not: null }, story: { status: { not: "rejected" } } },
    select: { storyId: true },
    orderBy: { id: "desc" },
  });
  if (byUrl?.storyId) return { storyId: byUrl.storyId, reason: "same_url" };

  const byContent = await db.rawItem.findFirst({
    where: { contentHash: input.contentHash, storyId: { not: null }, story: { status: { not: "rejected" } } },
    select: { storyId: true },
    orderBy: { id: "desc" },
  });
  if (byContent?.storyId) return { storyId: byContent.storyId, reason: "same_content" };

  const since = new Date(Date.now() - DUPLICATE_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
  const recent = await db.story.findMany({
    where: { status: { not: "rejected" }, createdAt: { gte: since } },
    select: { id: true, title: true },
    orderBy: { id: "desc" },
    take: 200,
  });
  let best: { id: number; score: number } | null = null;
  for (const s of recent) {
    const score = titleSimilarity(input.title, s.title);
    if (score >= TITLE_SIMILARITY_THRESHOLD && (!best || score > best.score)) {
      best = { id: s.id, score };
    }
  }
  return best ? { storyId: best.id, reason: "similar_title" } : null;
}

export interface RelatedGameDto {
  slug: string;
  title: string;
  description: string | null;
  /** มีเมื่อเกมเผยแพร่แล้ว — ใช้ดาวน์โหลด zip ด้วย consumer key */
  bundle_url: string | null;
}

export interface StoryDto {
  id: number;
  title: string;
  summary: string | null;
  body: string;
  category: string | null;
  tags: string[];
  language: string;
  status: StoryStatus;
  published_at: string | null;
  updated_at: string;
  sources: { source_name: string; source_url: string }[];
  images: { url: string; mime: string; width: number; height: number }[];
  related_game: RelatedGameDto | null;
}

type StoryWithRelations = Story & {
  category: { code: string } | null;
  relatedGame: {
    slug: string;
    title: string;
    description: string | null;
    status: "draft" | "published";
    activeVersionId: number | null;
  } | null;
  sources: { sourceName: string; sourceUrl: string }[];
  images: { storageKey: string; mime: string; width: number; height: number }[];
};

export function toStoryDto(story: StoryWithRelations, publicBaseUrl: string): StoryDto {
  const base = publicBaseUrl.replace(/\/+$/, "");
  const game = story.relatedGame;
  const related_game: RelatedGameDto | null = game
    ? {
        slug: game.slug,
        title: game.title,
        description: game.description,
        bundle_url:
          game.status === "published" && game.activeVersionId != null
            ? `${base}/v1/games/${game.slug}/bundle`
            : null,
      }
    : null;

  return {
    id: story.id,
    title: story.title,
    summary: story.summary,
    body: story.body,
    category: story.category?.code ?? null,
    tags: (story.tags as string[]) ?? [],
    language: story.language,
    status: story.status,
    published_at: story.publishedAt?.toISOString() ?? null,
    updated_at: story.updatedAt.toISOString(),
    sources: story.sources.map((s) => ({ source_name: s.sourceName, source_url: s.sourceUrl })),
    images: story.images.map((i) => ({
      url: `${base}/storage/images/${i.storageKey}`,
      mime: i.mime,
      width: i.width,
      height: i.height,
    })),
    related_game,
  };
}

export const storyInclude = {
  category: { select: { code: true } },
  relatedGame: {
    select: {
      slug: true,
      title: true,
      description: true,
      status: true,
      activeVersionId: true,
    },
  },
  sources: { select: { sourceName: true, sourceUrl: true }, orderBy: { id: "asc" } },
  images: { select: { storageKey: true, mime: true, width: true, height: true }, orderBy: { id: "asc" } },
} satisfies Prisma.StoryInclude;