import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { ingestSchema } from "../src/routes/ingest.js";
import { toStoryDto, type StoryDto } from "../src/lib/stories.js";

describe("ingest related_game_slug", () => {
  const base = {
    title: "เกมใหม่เปิดแล้ว",
    body: "เนื้อหาข่าวเกม...",
    source_name: "AI Writer",
    source_url: "https://example.com/game-news/1",
    published_at: "2026-12-08T10:00:00+07:00",
    category: "games",
    agent_id: "bot-a",
    external_id: "bot-a:game-1",
  };

  test("accepts a valid related_game_slug", () => {
    const r = ingestSchema.safeParse({ ...base, related_game_slug: "chicken-market-run" });
    assert.equal(r.success, true);
    if (r.success) assert.equal(r.data.related_game_slug, "chicken-market-run");
  });

  test("rejects invalid related_game_slug", () => {
    assert.equal(ingestSchema.safeParse({ ...base, related_game_slug: "Bad_Slug" }).success, false);
    assert.equal(ingestSchema.safeParse({ ...base, related_game_slug: "../x" }).success, false);
  });

  test("related_game_slug is optional", () => {
    const r = ingestSchema.safeParse(base);
    assert.equal(r.success, true);
    if (r.success) assert.equal(r.data.related_game_slug, undefined);
  });
});

describe("toStoryDto related_game", () => {
  const now = new Date("2026-12-08T03:00:00.000Z");

  function story(relatedGame: {
    slug: string;
    title: string;
    description: string | null;
    status: "draft" | "published";
    activeVersionId: number | null;
  } | null) {
    return {
      id: 1,
      title: "หัวข้อ",
      body: "เนื้อหา",
      summary: "สรุป",
      categoryId: 1,
      relatedGameId: relatedGame ? 9 : null,
      tags: ["arcade"],
      language: "th",
      status: "published" as const,
      contentHash: "a".repeat(64),
      approvedAt: now,
      approvedByKeyId: null,
      approvedByAdminId: null,
      publishedAt: now,
      createdAt: now,
      updatedAt: now,
      category: { code: "games" },
      relatedGame,
      sources: [{ sourceName: "AI", sourceUrl: "https://example.com/a" }],
      images: [{ storageKey: `${"b".repeat(64)}.webp`, mime: "image/webp", width: 800, height: 600 }],
    };
  }

  test("includes bundle_url when related game is published with active version", () => {
    const dto: StoryDto = toStoryDto(
      story({
        slug: "chicken-market-run",
        title: "ไก่ข้ามถนน",
        description: "อาร์เคด",
        status: "published",
        activeVersionId: 3,
      }),
      "https://news.example/",
    );
    assert.deepEqual(dto.related_game, {
      slug: "chicken-market-run",
      title: "ไก่ข้ามถนน",
      description: "อาร์เคด",
      bundle_url: "https://news.example/v1/games/chicken-market-run/bundle",
    });
    assert.equal(dto.images[0]?.url, `https://news.example/storage/images/${"b".repeat(64)}.webp`);
  });

  test("omits bundle_url when game is draft", () => {
    const dto = toStoryDto(
      story({
        slug: "chicken-market-run",
        title: "ไก่ข้ามถนน",
        description: null,
        status: "draft",
        activeVersionId: 1,
      }),
      "https://news.example",
    );
    assert.equal(dto.related_game?.bundle_url, null);
  });

  test("related_game is null when unset", () => {
    const dto = toStoryDto(story(null), "https://news.example");
    assert.equal(dto.related_game, null);
  });
});
